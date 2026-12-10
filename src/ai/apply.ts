import {
  beatsPerBar,
  INSTRUMENTS,
  MAX_BARS,
  type Clip,
  type InstrumentId,
  type Note,
  type Project,
  type Track,
} from '../types';
import { clamp, uid } from '../lib/util';
import { renderPart, ROLE_LABEL, diatonicTranspose, type PartRequest, type RenderContext } from '../lib/compose';
import { parseChord, transposeChord, noteNameToPitchClass } from '../lib/theory';
import {
  autoSections,
  chordGrid,
  cloneProject,
  createChord,
  createTrack,
  findTrack,
  keyModeLabel,
} from '../lib/project';
import { STYLE_RECIPES } from '../lib/styles';
import type { AIArrangement, AIPart, AIResponse, AIOp } from './types';

export interface ApplyOutcome {
  project: Project;
  messages: string[];
  focus?: { trackId?: string; clipId?: string };
  changed: boolean;
}

function barRangeLabel(startBar: number, bars: number): string {
  return bars <= 1 ? `第 ${startBar} 小节` : `第 ${startBar}–${startBar + bars - 1} 小节`;
}

function swingFor(style: string): number {
  return STYLE_RECIPES[style]?.swing ?? 0.05;
}

function humanizeFor(style: string): number {
  return STYLE_RECIPES[style]?.humanize ?? 0.5;
}

function defaultChordForKey(project: Project): string {
  return `${project.keyRoot}${project.keyMode === 'minor' ? 'm' : ''}`;
}

function extendProject(project: Project, requiredBars: number): Project {
  if (requiredBars <= project.bars) return project;
  const next = cloneProject(project);
  const bpb = beatsPerBar(next.timeSignature);
  const targetBars = Math.min(MAX_BARS, Math.max(requiredBars, next.bars));
  // 补齐和弦轨，避免新区间没有和弦可生成
  const lastChord = [...next.chords].sort((a, b) => a.start - b.start).at(-1);
  for (let bar = next.bars + 1; bar <= targetBars; bar += 1) {
    const start = (bar - 1) * bpb;
    const symbol = lastChord?.symbol ?? defaultChordForKey(next);
    next.chords.push(createChord(start, bpb, symbol));
  }
  next.bars = targetBars;
  next.updatedAt = Date.now();
  return next;
}

function renderContext(project: Project): RenderContext {
  return {
    keyRoot: project.keyRoot,
    keyMode: project.keyMode,
    timeSignature: project.timeSignature,
    style: project.style,
    swing: swingFor(project.style),
    humanize: humanizeFor(project.style),
    chordAtBar: (bar) => {
      const bpb = beatsPerBar(project.timeSignature);
      const chord = project.chords.find(
        (item) => item.start <= (bar - 1) * bpb + 1e-6 && item.start + item.length > (bar - 1) * bpb + 1e-6,
      );
      return chord?.symbol ?? defaultChordForKey(project);
    },
  };
}

function findFreeTrack(
  project: Project,
  instrument: InstrumentId,
  startBeat: number,
  endBeat: number,
): { track: Track; created: boolean } {
  const candidates = project.tracks.filter((track) => track.instrument === instrument);
  for (const track of candidates) {
    const overlaps = track.clips.some((clip) => clip.start < endBeat - 1e-6 && clip.start + clip.length > startBeat + 1e-6);
    if (!overlaps) return { track, created: false };
  }
  const baseName = INSTRUMENTS[instrument].label;
  const existingNames = new Set(project.tracks.map((track) => track.name));
  let name = baseName;
  let index = 2;
  while (existingNames.has(name)) {
    name = `${baseName} ${index}`;
    index += 1;
  }
  const track = createTrack(instrument, name);
  if (instrument === 'pad' || instrument === 'strings' || instrument === 'pluck') track.volume = 0.55;
  project.tracks.push(track);
  return { track, created: true };
}

function insertClip(track: Track, clip: Clip): void {
  track.clips.push(clip);
  track.clips.sort((a, b) => a.start - b.start);
}

function cleanEmpty(project: Project): void {
  for (const track of project.tracks) {
    track.clips = track.clips.filter((clip) => clip.notes.length > 0);
  }
  project.tracks = project.tracks.filter((track) => track.clips.length > 0);
}

function addPart(project: Project, part: AIPart): { project: Project; message: string; clipId?: string; trackId?: string } {
  const startBar = Math.max(1, Math.round(part.startBar));
  const requestedBars = Math.max(1, Math.round(part.bars));
  let next = extendProject(project, startBar + requestedBars - 1);
  const bars = clamp(requestedBars, 1, next.bars - startBar + 1);
  const bpb = beatsPerBar(next.timeSignature);
  const startBeat = (startBar - 1) * bpb;
  const endBeat = startBeat + bars * bpb;
  const fallbackChords = chordGrid(next, startBar, bars);
  const chords = (part.chords?.length ? part.chords : fallbackChords).slice(0, bars);
  const request: PartRequest = {
    role: part.role,
    instrument: part.instrument,
    startBar,
    bars,
    chords,
    pattern: part.pattern,
    density: part.density,
    velocity: part.velocity,
    octaveShift: part.octaveShift,
    seed: uid('ai'),
  };
  const render = renderPart(request, renderContext(next));
  if (render.notes.length === 0) {
    return { project: next, message: `没能为${barRangeLabel(startBar, bars)}生成音符（和弦可能无法识别）。` };
  }
  const { track, created } = findFreeTrack(next, render.instrument, startBeat, endBeat);
  const clip: Clip = {
    id: uid('clip'),
    name: `${ROLE_LABEL[part.role]} · ${barRangeLabel(startBar, bars)}`,
    start: startBeat,
    length: bars * bpb,
    notes: render.notes,
  };
  insertClip(track, clip);
  const instrumentLabel = INSTRUMENTS[render.instrument].label;
  const chordText = chords.length
    ? `，和弦 ${chords.slice(0, 4).join(' · ')}${chords.length > 4 ? ' …' : ''}`
    : '';
  const message = `${created ? '新建音轨并' : ''}在${barRangeLabel(startBar, bars)}加入 ${instrumentLabel}${ROLE_LABEL[part.role]}（${render.notes.length} 个音符${chordText}）`;
  return { project: next, message, clipId: clip.id, trackId: track.id };
}

function removeTrack(project: Project, target: string): string {
  const track = findTrack(project, target);
  if (!track) return `没有找到「${target}」音轨，已跳过。`;
  project.tracks = project.tracks.filter((item) => item.id !== track.id);
  return `删除了「${track.name}」音轨`;
}

function setInstrument(project: Project, target: string, instrument: InstrumentId): string {
  const track = findTrack(project, target);
  if (!track) return `没有找到「${target}」音轨，已跳过。`;
  const wasDefaultName = track.name === INSTRUMENTS[track.instrument].label;
  track.instrument = instrument;
  track.color = INSTRUMENTS[instrument].color;
  if (wasDefaultName) track.name = INSTRUMENTS[instrument].label;
  return `把「${track.name}」换成了${INSTRUMENTS[instrument].label}`;
}

function setChords(project: Project, startBar: number, chords: string[]): { project: Project; message: string } {
  const valid = chords.filter((symbol) => parseChord(symbol) !== null);
  if (!valid.length) return { project, message: '和弦写法无法识别，已跳过。' };
  const bpb = beatsPerBar(project.timeSignature);
  const bars = valid.length;
  const next = extendProject(project, startBar + bars - 1);
  const rangeStart = (startBar - 1) * bpb;
  const rangeEnd = rangeStart + bars * bpb;
  next.chords = next.chords.filter(
    (chord) => !(chord.start < rangeEnd - 1e-6 && chord.start + chord.length > rangeStart + 1e-6),
  );
  valid.forEach((symbol, index) => {
    const chord = parseChord(symbol);
    if (!chord) return;
    next.chords.push(createChord(rangeStart + index * bpb, bpb, chord.symbol));
  });
  next.chords.sort((a, b) => a.start - b.start);
  return {
    project: next,
    message: `${barRangeLabel(startBar, bars)}的和弦改为 ${valid.join(' · ')}`,
  };
}

function transposeNotesInRange(project: Project, semitones: number, startBar: number, endBar: number): number {
  const bpb = beatsPerBar(project.timeSignature);
  const startBeat = (startBar - 1) * bpb;
  const endBeat = endBar * bpb;
  let count = 0;
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      for (const note of clip.notes) {
        const absolute = clip.start + note.start;
        if (absolute >= startBeat - 1e-6 && absolute < endBeat - 1e-6) {
          note.pitch = clamp(note.pitch + semitones, 0, 127);
          count += 1;
        }
      }
    }
  }
  for (const chord of project.chords) {
    if (chord.start >= startBeat - 1e-6 && chord.start < endBeat - 1e-6) {
      chord.symbol = transposeChord(chord.symbol, semitones);
    }
  }
  return count;
}

function clearRange(project: Project, startBar: number, endBar: number): string {
  const bpb = beatsPerBar(project.timeSignature);
  const startBeat = (startBar - 1) * bpb;
  const endBeat = endBar * bpb;
  let removed = 0;
  for (const track of project.tracks) {
    track.clips = track.clips
      .map((clip) => {
        const notes = clip.notes.filter((note) => {
          const absolute = clip.start + note.start;
          const inside = absolute >= startBeat - 1e-6 && absolute < endBeat - 1e-6;
          if (inside) removed += 1;
          return !inside;
        });
        return { ...clip, notes };
      })
      .filter((clip) => clip.notes.length > 0);
  }
  const rangeEnd = endBar * bpb;
  project.chords = project.chords.filter(
    (chord) => !(chord.start < rangeEnd - 1e-6 && chord.start + chord.length > startBeat + 1e-6),
  );
  project.tracks = project.tracks.filter((track) => track.clips.length > 0);
  return `清空了第 ${startBar}–${endBar} 小节（移除 ${removed} 个音符）`;
}

function harmonize(project: Project, target: string | undefined, interval: 'third' | 'sixth' | 'octave'): string {
  const melodicInstruments: InstrumentId[] = ['lead', 'piano', 'epiano', 'bells', 'pluck', 'guitar', 'organ', 'strings'];
  const track =
    (target ? findTrack(project, target) : undefined) ??
    project.tracks.find((item) => melodicInstruments.includes(item.instrument) && !item.muted) ??
    project.tracks.find((item) => item.clips.length > 0);
  if (!track) return '没有可用于和声的音轨，已跳过。';
  const steps = interval === 'third' ? -2 : interval === 'sixth' ? -5 : -7;
  const harmonyInstrument: InstrumentId = track.instrument === 'strings' || track.instrument === 'pad' ? 'organ' : 'strings';
  const harmonyName = `${track.name} · 和声`;
  const harmonyTrack = createTrack(harmonyInstrument, harmonyName);
  harmonyTrack.volume = Math.min(0.62, track.volume * 0.8);
  let noteCount = 0;
  for (const clip of track.clips) {
    const notes: Note[] = clip.notes.map((note) => {
      noteCount += 1;
      return {
        ...note,
        id: uid('n'),
        pitch: clamp(diatonicTranspose(note.pitch, project.keyRoot, project.keyMode, steps), 0, 127),
        velocity: note.velocity * 0.8,
      };
    });
    harmonyTrack.clips.push({
      id: uid('clip'),
      name: `${clip.name} · 和声`,
      start: clip.start,
      length: clip.length,
      notes,
    });
  }
  project.tracks.push(harmonyTrack);
  const intervalLabel = interval === 'third' ? '三度' : interval === 'sixth' ? '六度' : '八度';
  return `为「${track.name}」增加了${intervalLabel}下叠和声 ${noteCount} 个音符`;
}

function applyOp(project: Project, op: AIOp, messages: string[]): { project: Project; focus?: ApplyOutcome['focus'] } {
  let next = project;
  switch (op.type) {
    case 'addPart': {
      const result = addPart(next, op.part);
      next = result.project;
      messages.push(result.message);
      return { project: next, focus: result.clipId ? { clipId: result.clipId, trackId: result.trackId } : undefined };
    }
    case 'removeTrack':
      messages.push(removeTrack(next, op.target));
      return { project: next };
    case 'setInstrument':
      messages.push(setInstrument(next, op.target, op.instrument));
      return { project: next };
    case 'setChords': {
      const result = setChords(next, op.startBar, op.chords);
      messages.push(result.message);
      return { project: result.project };
    }
    case 'setTempo':
      next = { ...cloneProject(next), bpm: op.bpm };
      messages.push(`速度调整为 ${op.bpm} BPM`);
      return { project: next };
    case 'setKey': {
      const oldPc = noteNameToPitchClass(next.keyRoot) ?? 0;
      const newPc = noteNameToPitchClass(op.root) ?? 0;
      const diff = ((newPc - oldPc + 18) % 12) - 6;
      next = cloneProject(next);
      if (diff !== 0) transposeNotesInRange(next, diff, 1, next.bars);
      next.keyRoot = op.root;
      next.keyMode = op.mode;
      messages.push(`调性改为 ${op.root} ${keyModeLabel(op.mode)}${diff !== 0 ? `（整体移调 ${diff > 0 ? '+' : ''}${diff} 半音）` : ''}`);
      return { project: next };
    }
    case 'transposeRange': {
      const startBar = clamp(op.startBar ?? 1, 1, next.bars);
      const endBar = clamp(op.endBar ?? next.bars, startBar, next.bars);
      next = cloneProject(next);
      const count = transposeNotesInRange(next, op.semitones, startBar, endBar);
      messages.push(`第 ${startBar}–${endBar} 小节移调 ${op.semitones > 0 ? '+' : ''}${op.semitones} 半音（${count} 个音符）`);
      return { project: next };
    }
    case 'clearRange': {
      const startBar = clamp(op.startBar ?? 1, 1, next.bars);
      const endBar = clamp(op.endBar ?? next.bars, startBar, next.bars);
      next = cloneProject(next);
      messages.push(clearRange(next, startBar, endBar));
      return { project: next };
    }
    case 'setVolume': {
      const track = findTrack(next, op.target);
      if (!track) {
        messages.push(`没有找到「${op.target}」音轨，已跳过。`);
        return { project: next };
      }
      next = cloneProject(next);
      const targetTrack = next.tracks.find((item) => item.id === track.id);
      if (targetTrack) targetTrack.volume = clamp(op.volume, 0, 1);
      messages.push(`「${track.name}」音量调整为 ${Math.round(clamp(op.volume, 0, 1) * 100)}%`);
      return { project: next };
    }
    case 'harmonize':
      next = cloneProject(next);
      messages.push(harmonize(next, op.target, op.interval ?? 'third'));
      return { project: next };
    case 'renameTrack': {
      const track = findTrack(next, op.target);
      if (!track) {
        messages.push(`没有找到「${op.target}」音轨，已跳过。`);
        return { project: next };
      }
      next = cloneProject(next);
      const targetTrack = next.tracks.find((item) => item.id === track.id);
      if (targetTrack) targetTrack.name = op.name;
      messages.push(`音轨改名为「${op.name}」`);
      return { project: next };
    }
    default:
      return { project: next };
  }
}

export function projectFromArrangement(
  arrangement: AIArrangement,
  prompt: string,
): { project: Project; messages: string[]; focus?: ApplyOutcome['focus'] } {
  const bars = clamp(Math.round(arrangement.bars ?? 16), 2, Math.min(MAX_BARS, 64));
  const bpm = clamp(Math.round(arrangement.bpm ?? 96), 40, 220);
  const keyRoot = arrangement.keyRoot ?? 'C';
  const keyMode = arrangement.keyMode ?? 'major';
  const style = arrangement.style ?? 'custom';
  const base: Project = {
    version: 2,
    id: uid('song'),
    name: arrangement.name || prompt.slice(0, 24) || 'AI 新作品',
    bpm,
    timeSignature: [4, 4],
    keyRoot,
    keyMode,
    bars,
    tracks: [],
    audioTracks: [],
    chords: [],
    sections: [],
    style,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const bpb = beatsPerBar(base.timeSignature);
  const fallback = defaultChordForKey(base);
  const chordByBar: string[] = new Array(bars).fill(fallback);
  const providedChords = arrangement.chords ?? [];
  for (let index = 0; index < bars; index += 1) {
    const symbol = providedChords[index];
    if (symbol && parseChord(symbol)) chordByBar[index] = parseChord(symbol)!.symbol;
  }
  for (const part of arrangement.parts) {
    if (!part.chords) continue;
    part.chords.forEach((symbol, index) => {
      const barIndex = part.startBar - 1 + index;
      if (barIndex >= 0 && barIndex < bars && parseChord(symbol)) chordByBar[barIndex] = parseChord(symbol)!.symbol;
    });
  }

  const ctx: RenderContext = {
    keyRoot,
    keyMode,
    timeSignature: [4, 4],
    style,
    swing: swingFor(style),
    humanize: humanizeFor(style),
    chordAtBar: (bar) => chordByBar[bar - 1] ?? fallback,
  };
  const roleOrder = ['chords', 'pad', 'arp', 'bass', 'drums', 'melody', 'counter'];
  const trackByInstrument = new Map<InstrumentId, Track>();
  const messages: string[] = [];
  let firstClip: { trackId: string; clipId: string } | undefined;

  const parts = [...arrangement.parts].sort((a, b) => {
    const roleDiff = roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role);
    return roleDiff !== 0 ? roleDiff : a.startBar - b.startBar;
  });

  for (const part of parts) {
    const startBar = clamp(part.startBar, 1, bars);
    const partBars = clamp(part.bars, 1, bars - startBar + 1);
    const chords = part.chords?.length ? part.chords.slice(0, partBars) : chordByBar.slice(startBar - 1, startBar - 1 + partBars);
    const render = renderPart(
      {
        role: part.role,
        instrument: part.instrument,
        startBar,
        bars: partBars,
        chords,
        pattern: part.pattern,
        density: part.density,
        velocity: part.velocity,
        octaveShift: part.octaveShift,
        seed: uid('arr'),
      },
      ctx,
    );
    if (!render.notes.length) continue;
    let track = trackByInstrument.get(render.instrument);
    if (!track) {
      track = createTrack(render.instrument);
      if (part.role === 'pad' || part.role === 'arp') track.volume = 0.55;
      else if (part.role === 'drums') track.volume = 0.72;
      trackByInstrument.set(render.instrument, track);
      base.tracks.push(track);
    }
    const clip = {
      id: uid('clip'),
      name: `${ROLE_LABEL[part.role]} · ${barRangeLabel(startBar, partBars)}`,
      start: (startBar - 1) * bpb,
      length: partBars * bpb,
      notes: render.notes,
    };
    track.clips.push(clip);
    if (!firstClip) firstClip = { trackId: track.id, clipId: clip.id };
    const section = (arrangement.sections ?? autoSections(bars, style)).find(
      (item) => startBar >= item.startBar && startBar < item.startBar + item.bars,
    );
    messages.push(
      `第 ${startBar}–${startBar + partBars - 1} 小节：${INSTRUMENTS[render.instrument].label}${ROLE_LABEL[part.role]}${section ? `（${section.name}）` : ''}`,
    );
  }

  if (base.tracks.length === 0) {
    throw new Error('AI 给出的乐器与和弦无法生成有效音符。');
  }

  for (let index = 0; index < bars; index += 1) {
    base.chords.push(createChord(index * bpb, bpb, chordByBar[index]));
  }
  const sections = arrangement.sections?.length ? arrangement.sections : autoSections(bars, style);
  base.sections = sections.map((section) => ({
    id: uid('sec'),
    name: section.name,
    startBar: section.startBar,
    bars: section.bars,
  }));
  for (const track of base.tracks) track.clips.sort((a, b) => a.start - b.start);
  base.updatedAt = Date.now();
  return { project: base, messages, focus: firstClip };
}

export function applyAIResponse(
  project: Project,
  response: AIResponse,
  prompt: string,
): ApplyOutcome {
  if (response.mode === 'arrangement' && response.arrangement) {
    const result = projectFromArrangement(response.arrangement, prompt);
    return {
      project: result.project,
      messages: [response.summary, ...result.messages.slice(0, 8)],
      focus: result.focus,
      changed: true,
    };
  }
  if (!response.ops || response.ops.length === 0) {
    return { project, messages: ['没有可执行的修改。'], changed: false };
  }
  let current = cloneProject(project);
  const messages: string[] = [];
  let focus: ApplyOutcome['focus'];
  for (const op of response.ops) {
    try {
      const result = applyOp(current, op, messages);
      current = result.project;
      if (result.focus) focus = result.focus;
    } catch (error) {
      messages.push(`有一项操作没有成功：${(error as Error).message}`);
    }
  }
  cleanEmpty(current);
  current.updatedAt = Date.now();
  return {
    project: current,
    messages: [response.summary, ...messages],
    focus,
    changed: true,
  };
}
