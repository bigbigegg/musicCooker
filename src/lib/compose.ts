import type { InstrumentId, KeyMode, Note } from '../types';
import { INSTRUMENTS, beatsPerBar } from '../types';
import {
  keyPitchClasses,
  mod,
  nearestChordTone,
  noteNameToPitchClass,
  parseChord,
  pitchClassToName,
  rootMidiInRange,
  scalePitches,
  voiceChord,
} from './theory';
import { chance, pick, seeded, type Rng } from './rng';
import { drumStyleFor, renderDrums } from '../audio/drums';
import { uid } from './util';

export type PartRole = 'chords' | 'bass' | 'melody' | 'counter' | 'drums' | 'arp' | 'pad';

export interface PartRequest {
  role: PartRole;
  instrument?: InstrumentId;
  startBar: number;
  bars: number;
  /** 每个小节一个和弦；不提供则从项目和弦轨读取。 */
  chords?: string[];
  pattern?: string;
  /** 0..1，控制加花/音符密度。 */
  density?: number;
  velocity?: number;
  /** 段落能量 0..1，弱化前奏、强化副歌。 */
  intensity?: number;
  octaveShift?: number;
  seed?: number | string;
  /** 片段显示名 */
  name?: string;
}

export interface RenderContext {
  keyRoot: string;
  keyMode: KeyMode;
  timeSignature: [number, number];
  style: string;
  swing: number;
  humanize: number;
  chordAtBar: (bar: number) => string;
}

export interface PartRender {
  role: PartRole;
  instrument: InstrumentId;
  startBar: number;
  bars: number;
  /** 绝对拍数 */
  clipStart: number;
  clipLength: number;
  /** 相对 clip 起点 */
  notes: Note[];
  name: string;
}

export const ROLE_LABEL: Record<PartRole, string> = {
  chords: '和弦',
  bass: '贝斯',
  melody: '旋律',
  counter: '副旋律',
  drums: '节奏',
  arp: '琶音',
  pad: '铺底',
};

const DEFAULT_INSTRUMENT: Record<PartRole, InstrumentId> = {
  chords: 'piano',
  bass: 'bass',
  melody: 'lead',
  counter: 'strings',
  drums: 'drums',
  arp: 'pluck',
  pad: 'pad',
};

const CHORD_RANGE: Partial<Record<InstrumentId, [number, number, number]>> = {
  piano: [48, 76, 4],
  epiano: [48, 76, 4],
  guitar: [52, 80, 5],
  organ: [48, 74, 4],
  strings: [48, 82, 5],
  pad: [45, 79, 5],
  bells: [64, 88, 3],
  pluck: [55, 82, 4],
  lead: [52, 80, 4],
};

const MELODY_RANGE: Partial<Record<InstrumentId, [number, number]>> = {
  lead: [67, 89],
  piano: [64, 88],
  epiano: [67, 88],
  bells: [72, 96],
  guitar: [60, 84],
  pluck: [67, 89],
  strings: [60, 84],
  pad: [60, 84],
  organ: [60, 84],
};

const BASS_RANGE: [number, number] = [33, 47];

interface Hit {
  t: number;
  d: number;
  v: number;
}

const CHORD_HITS: Record<string, Hit[]> = {
  block: [
    { t: 0, d: 1.8, v: 1 },
    { t: 2, d: 1.8, v: 0.86 },
  ],
  syncopated: [
    { t: 0, d: 1.35, v: 1 },
    { t: 1.5, d: 0.8, v: 0.74 },
    { t: 2.5, d: 1.25, v: 0.9 },
  ],
  strum: [
    { t: 0, d: 1.85, v: 1 },
    { t: 1.5, d: 0.7, v: 0.7 },
    { t: 2.5, d: 1.35, v: 0.88 },
  ],
  pulse: [
    { t: 0.5, d: 0.24, v: 0.82 },
    { t: 1.5, d: 0.24, v: 0.72 },
    { t: 2.5, d: 0.24, v: 0.82 },
    { t: 3.5, d: 0.24, v: 0.72 },
  ],
  stab: [
    { t: 0, d: 0.3, v: 1 },
    { t: 1.5, d: 0.24, v: 0.8 },
    { t: 2.5, d: 0.3, v: 0.9 },
  ],
  sustain: [{ t: 0, d: 99, v: 0.9 }],
};

const BASS_PATTERNS: Record<string, Array<{ t: number; d: number; which: 'root' | 'fifth' | 'octave' | 'third' | 'approach'; v: number }>> = {
  root: [
    { t: 0, d: 1.6, which: 'root', v: 1 },
    { t: 2.5, d: 1.35, which: 'root', v: 0.85 },
  ],
  root5: [
    { t: 0, d: 1.45, which: 'root', v: 1 },
    { t: 2, d: 1.35, which: 'fifth', v: 0.85 },
  ],
  root8: [
    { t: 0, d: 0.85, which: 'root', v: 1 },
    { t: 1, d: 0.85, which: 'root', v: 0.8 },
    { t: 2, d: 0.85, which: 'root', v: 0.92 },
    { t: 3, d: 0.85, which: 'fifth', v: 0.78 },
  ],
  octave: [
    { t: 0, d: 0.42, which: 'root', v: 1 },
    { t: 0.5, d: 0.42, which: 'octave', v: 0.76 },
    { t: 1, d: 0.42, which: 'root', v: 0.9 },
    { t: 1.5, d: 0.42, which: 'octave', v: 0.76 },
    { t: 2, d: 0.42, which: 'root', v: 0.95 },
    { t: 2.5, d: 0.42, which: 'octave', v: 0.76 },
    { t: 3, d: 0.42, which: 'root', v: 0.9 },
    { t: 3.5, d: 0.42, which: 'octave', v: 0.76 },
  ],
  walking: [
    { t: 0, d: 0.9, which: 'root', v: 1 },
    { t: 1, d: 0.9, which: 'third', v: 0.85 },
    { t: 2, d: 0.9, which: 'fifth', v: 0.9 },
    { t: 3, d: 0.9, which: 'approach', v: 0.85 },
  ],
  syncopated: [
    { t: 0, d: 0.7, which: 'root', v: 1 },
    { t: 1.5, d: 0.45, which: 'root', v: 0.78 },
    { t: 2.5, d: 0.75, which: 'fifth', v: 0.9 },
    { t: 3.25, d: 0.35, which: 'octave', v: 0.7 },
  ],
  offbeat: [
    { t: 0.5, d: 0.22, which: 'root', v: 1 },
    { t: 1.5, d: 0.22, which: 'root', v: 0.9 },
    { t: 2.5, d: 0.22, which: 'root', v: 1 },
    { t: 3.5, d: 0.22, which: 'root', v: 0.9 },
  ],
  sub: [{ t: 0, d: 99, which: 'root', v: 1 }],
};

const RHYTHM_CELLS: number[][] = [
  [0, 1, 2, 3],
  [0, 0.75, 1.5, 2.5],
  [0, 1.5, 2, 3],
  [0, 0.5, 1, 1.5, 2, 3],
  [0, 2, 3.5],
  [0.5, 1.5, 2.5, 3.5],
  [0, 1, 2.5],
];

function safeChord(symbol: string, ctx: RenderContext): string {
  return parseChord(symbol) ? symbol : `${ctx.keyRoot}${ctx.keyMode === 'minor' ? 'm' : ''}`;
}

export function partChords(req: PartRequest, ctx: RenderContext): string[] {
  const result: string[] = [];
  for (let i = 0; i < req.bars; i += 1) {
    const symbol = req.chords?.[i] ?? ctx.chordAtBar(req.startBar + i);
    result.push(safeChord(symbol, ctx));
  }
  return result;
}

function humanized(
  rng: Rng,
  note: { pitch: number; start: number; duration: number; velocity: number },
  ctx: RenderContext,
  limit: number,
): Note | null {
  const start = note.start + (rng() - 0.5) * ctx.humanize * 0.08;
  const clampedStart = Math.max(0, Math.min(start, limit - 0.06));
  const duration = Math.max(0.06, Math.min(note.duration, limit - clampedStart));
  if (clampedStart < 0 || duration <= 0.01) return null;
  return {
    id: uid('n'),
    pitch: Math.round(Math.max(0, Math.min(127, note.pitch))),
    start: Math.round(clampedStart * 48) / 48,
    duration: Math.round(duration * 48) / 48,
    velocity: Math.max(0.05, Math.min(1, note.velocity + (rng() - 0.5) * 0.06)),
  };
}

function instrumentFor(role: PartRole, req: PartRequest): InstrumentId {
  return req.instrument ?? DEFAULT_INSTRUMENT[role];
}

function chordPatternFor(role: PartRole, instrument: InstrumentId, style: string, requested?: string): string {
  if (requested && (CHORD_HITS[requested] || requested === 'arp8' || requested === 'arp16')) return requested;
  if (role === 'pad') return 'sustain';
  if (role === 'arp') return style === 'edm' ? 'arp16' : 'arp8';
  switch (style) {
    case 'lofi':
    case 'rnb':
      return 'syncopated';
    case 'jazz':
      return 'syncopated';
    case 'folk':
      return 'strum';
    case 'rock':
      return instrument === 'guitar' ? 'strum' : 'block';
    case 'edm':
      return 'pulse';
    case 'cinematic':
    case 'ambient':
      return 'sustain';
    case 'chinese':
      return 'arp8';
    default:
      return 'block';
  }
}

function bassPatternFor(style: string, requested?: string): string {
  if (requested && BASS_PATTERNS[requested]) return requested;
  switch (style) {
    case 'jazz':
      return 'walking';
    case 'lofi':
    case 'rnb':
      return 'syncopated';
    case 'edm':
      return 'offbeat';
    case 'cinematic':
    case 'ambient':
      return 'sub';
    case 'chinese':
      return 'root5';
    case 'rock':
      return 'root8';
    case 'bossa':
      return 'root5';
    default:
      return 'root';
  }
}

function arpSequence(voicing: number[], step: number, upDown: boolean): number {
  if (voicing.length === 0) return 60;
  const extended = [...voicing, voicing[0] + 12, voicing[1] !== undefined ? voicing[1] + 12 : voicing[0] + 12];
  let index: number;
  if (upDown) {
    const cycle = Math.max(2, extended.length * 2 - 2);
    const position = step % cycle;
    index = position < extended.length ? position : cycle - position;
  } else {
    index = step % extended.length;
  }
  return extended[Math.min(extended.length - 1, Math.max(0, index))];
}

function renderChordal(req: PartRequest, ctx: RenderContext, notes: Note[]): void {
  const instrument = instrumentFor(req.role, req);
  const bpb = beatsPerBar(ctx.timeSignature);
  const patternName = chordPatternFor(req.role, instrument, ctx.style, req.pattern);
  const isArp = patternName === 'arp8' || patternName === 'arp16';
  const hits = CHORD_HITS[patternName] ?? CHORD_HITS.block;
  const [low, high, maxNotes] = CHORD_RANGE[instrument] ?? [48, 76, 4];
  const chords = partChords(req, ctx);
  const rng = seeded(`${String(req.seed ?? '')}-${req.role}-${instrument}`);
  const density = req.density ?? 0.7;
  const baseVelocity = (req.velocity ?? 0.72) * (0.72 + (req.intensity ?? 1) * 0.28);
  let prev: number[] | null = null;
  const octaveShift = (req.octaveShift ?? 0) * 12;
  const partBeats = req.bars * bpb;

  for (let bar = 0; bar < req.bars; bar += 1) {
    const symbol = chords[bar];
    const voicing = voiceChord(symbol, prev, low + octaveShift, high + octaveShift, maxNotes);
    if (voicing.length === 0) continue;
    prev = voicing;
    const barStart = bar * bpb;

    if (isArp) {
      const steps = patternName === 'arp16' ? 16 : 8;
      const stepLen = bpb / steps;
      const gate = stepLen * (patternName === 'arp16' ? 0.75 : 0.85);
      for (let step = 0; step < steps; step += 1) {
        if (chance(rng, 0.04)) continue;
        const pitch = arpSequence(voicing, step, true) + octaveShift;
        const start = barStart + step * stepLen + (ctx.swing && step % 2 === 1 ? ctx.swing * 0.5 : 0);
        const accent = step % 4 === 0 ? 1 : step % 2 === 0 ? 0.82 : 0.68;
        const note = humanized(
          rng,
          { pitch, start, duration: gate, velocity: baseVelocity * accent * (0.85 + density * 0.2) },
          ctx,
          partBeats,
        );
        if (note) notes.push(note);
      }
      continue;
    }

    for (const hit of hits) {
      if (hit.t >= bpb) continue;
      if (chance(rng, patternName === 'sustain' ? 0 : (1 - density) * 0.18)) continue;
      if (hit.t === 0 && bar > 0 && chance(rng, 0.06)) continue;
      const duration = hit.d > bpb ? bpb - 0.04 : hit.d;
      const stagger = patternName === 'strum' ? 0.016 : 0;
      voicing.forEach((pitch, index) => {
        if (patternName === 'strum' && index > 0 && chance(rng, 0.08)) return;
        const note = humanized(
          rng,
          {
            pitch: pitch + octaveShift,
            start: barStart + hit.t + index * stagger,
            duration: Math.max(0.08, duration - index * stagger * 0.5),
            velocity: baseVelocity * hit.v * (index === 0 ? 1 : 0.9),
          },
          ctx,
          partBeats,
        );
        if (note) notes.push(note);
      });
    }
  }
}

function renderBass(req: PartRequest, ctx: RenderContext, notes: Note[]): void {
  const bpb = beatsPerBar(ctx.timeSignature);
  const chords = partChords(req, ctx);
  const patternName = bassPatternFor(ctx.style, req.pattern);
  const spec = BASS_PATTERNS[patternName] ?? BASS_PATTERNS.root;
  const rng = seeded(`${String(req.seed ?? '')}-bass`);
  const baseVelocity = (req.velocity ?? 0.8) * (0.72 + (req.intensity ?? 1) * 0.28);
  const partBeats = req.bars * bpb;
  const octaveShift = (req.octaveShift ?? 0) * 12;

  for (let bar = 0; bar < req.bars; bar += 1) {
    const symbol = chords[bar];
    const parsed = parseChord(symbol);
    const root = rootMidiInRange(symbol, BASS_RANGE[0], BASS_RANGE[1]) + octaveShift;
    const fifth = (() => {
      let value = root + 7;
      if (value > BASS_RANGE[1] + 2) value -= 12;
      return value;
    })();
    const third = (() => {
      if (!parsed) return root + 4;
      const thirdInterval = parsed.intervals.find((interval) => interval === 3 || interval === 4) ?? 4;
      let value = root + thirdInterval;
      if (value > BASS_RANGE[1] + 2) value -= 12;
      return value;
    })();
    const nextSymbol = chords[(bar + 1) % chords.length];
    const nextRoot = rootMidiInRange(nextSymbol, BASS_RANGE[0], BASS_RANGE[1]) + octaveShift;
    const approach = nextRoot > root ? nextRoot - 1 : nextRoot + 1;
    for (const hit of spec) {
      if (hit.t >= bpb) continue;
      const duration = hit.d > bpb ? bpb - 0.04 : hit.d;
      let pitch = root;
      if (hit.which === 'fifth') pitch = fifth;
      else if (hit.which === 'octave') pitch = root + 12;
      else if (hit.which === 'third') pitch = third;
      else if (hit.which === 'approach') pitch = approach;
      if (pitch > 55) pitch -= 12;
      if (pitch < 24) pitch += 12;
      const start = bar * bpb + hit.t + (ctx.swing && Math.abs((hit.t % 1) - 0.5) < 1e-6 ? ctx.swing * 0.5 : 0);
      const note = humanized(
        rng,
        { pitch, start, duration, velocity: baseVelocity * hit.v * (0.9 + rng() * 0.1) },
        ctx,
        partBeats,
      );
      if (note) notes.push(note);
    }
  }
}

function renderMelody(req: PartRequest, ctx: RenderContext, notes: Note[]): void {
  const instrument = instrumentFor(req.role, req);
  const bpb = beatsPerBar(ctx.timeSignature);
  const [low, high] = MELODY_RANGE[instrument] ?? [67, 88];
  const shift = (req.octaveShift ?? 0) * 12;
  const rangeLow = req.role === 'counter' ? low - 12 : low;
  const scale = scalePitches(ctx.keyRoot, ctx.keyMode, Math.max(rangeLow + shift, 0), high + shift);
  if (scale.length < 5) return;
  const chords = partChords(req, ctx);
  const rng = seeded(`${String(req.seed ?? '')}-${req.role}-${instrument}`);
  const density = req.density ?? (req.role === 'counter' ? 0.5 : 0.6);
  const baseVelocity = (req.velocity ?? 0.7) * (0.7 + (req.intensity ?? 1) * 0.3);
  const partBeats = req.bars * bpb;
  const phraseBars = Math.min(4, Math.max(2, req.bars >= 4 ? 4 : req.bars));
  const middle = Math.floor(scale.length * 0.45);
  let cell: number[] = pick(rng, RHYTHM_CELLS);
  let degrees: number[] = [];

  for (let bar = 0; bar < req.bars; bar += 1) {
    const chord = chords[bar];
    const barStart = bar * bpb;
    const phraseIndex = bar % phraseBars;
    if (phraseIndex === 0) {
      const pool = density < 0.45 ? RHYTHM_CELLS.slice(4) : RHYTHM_CELLS;
      cell = pick(rng, pool);
      degrees = [];
      let cursor = middle + Math.floor((rng() - 0.5) * 5);
      for (let i = 0; i < cell.length; i += 1) {
        const move = pick(rng, [0, 1, 1, 2, -1, -2, 0]);
        const shape = i === cell.length - 1 ? -Math.abs(move || 1) : move;
        cursor = Math.max(2, Math.min(scale.length - 4, cursor + shape));
        degrees.push(cursor);
      }
    } else if (phraseIndex === 2) {
      degrees = degrees.map((degree, index) => degree + ((index + bar) % 3 === 0 ? 1 : 0));
    }

    const isPhraseEnd = phraseIndex === phraseBars - 1;
    const localCell = isPhraseEnd ? [0, 2].filter((value) => value < bpb) : cell;

    for (let i = 0; i < localCell.length && i < degrees.length; i += 1) {
      const onset = localCell[i];
      if (onset >= bpb) continue;
      if (onset !== 0 && chance(rng, (1 - density) * 0.35)) continue;
      if (isPhraseEnd && i === 1 && rng() < 0.25) continue;
      const degree = degrees[i];
      let pitch = scale[Math.max(0, Math.min(scale.length - 1, degree))];
      const isStrong = Math.abs(onset % 2) < 1e-6;
      if (isStrong || onset === 0 || rng() < 0.2) {
        pitch = nearestChordTone(pitch, chord, 5);
      }
      if (isPhraseEnd && i === localCell.length - 1) {
        pitch = nearestChordTone(pitch, chord, 8);
      }
      const nextOnset = localCell[i + 1] ?? bpb;
      let duration = Math.min(nextOnset - onset, bpb - onset);
      if (isPhraseEnd) duration = Math.max(duration, Math.min(bpb - onset, 1.6));
      duration = Math.max(0.16, duration - 0.06);
      const start = barStart + onset + (ctx.swing && Math.abs((onset % 1) - 0.5) < 1e-6 ? ctx.swing * 0.5 : 0);
      const accent = onset === 0 ? 1 : onset % 1 === 0 ? 0.88 : 0.72;
      const note = humanized(
        rng,
        { pitch, start, duration, velocity: baseVelocity * accent },
        ctx,
        partBeats,
      );
      if (note) notes.push(note);
    }
  }
}

function renderPad(req: PartRequest, ctx: RenderContext, notes: Note[]): void {
  const instrument = instrumentFor('pad', req);
  const bpb = beatsPerBar(ctx.timeSignature);
  const chords = partChords(req, ctx);
  const rng = seeded(`${String(req.seed ?? '')}-pad`);
  const baseVelocity = (req.velocity ?? 0.5) * (0.7 + (req.intensity ?? 1) * 0.3);
  const [low, high] = (CHORD_RANGE[instrument] ?? [43, 79, 5]).slice(0, 2);
  const octaveShift = (req.octaveShift ?? 0) * 12;
  const partBeats = req.bars * bpb;
  let prev: number[] | null = null;

  for (let bar = 0; bar < req.bars; bar += 1) {
    const symbol = chords[bar];
    const voicing = voiceChord(symbol, prev, low + octaveShift, high + octaveShift, 5);
    if (!voicing.length) continue;
    prev = voicing;
    const duration = bpb - 0.02;
    for (const pitch of voicing) {
      const note = humanized(
        rng,
        {
          pitch,
          start: bar * bpb + (rng() - 0.5) * 0.02,
          duration,
          velocity: baseVelocity * (0.9 + rng() * 0.1),
        },
        ctx,
        partBeats,
      );
      if (note) notes.push(note);
    }
    if ((req.density ?? 0.5) > 0.55) {
      const top = voicing[voicing.length - 1] + 12;
      const note = humanized(rng, { pitch: top, start: bar * bpb, duration, velocity: baseVelocity * 0.5 }, ctx, partBeats);
      if (note) notes.push(note);
    }
  }
}

/** 按乐句渲染一个声部（和弦 / 贝斯 / 鼓 / 旋律 / 琶音 / 铺底）。 */
export function renderPart(req: PartRequest, ctx: RenderContext): PartRender {
  const instrument = instrumentFor(req.role, req);
  const bpb = beatsPerBar(ctx.timeSignature);
  const startBar = Math.max(1, Math.round(req.startBar));
  const bars = Math.max(1, Math.round(req.bars));
  const normalized: PartRequest = { ...req, startBar, bars };
  const notes: Note[] = [];

  if (req.role === 'drums') {
    const style = drumStyleFor(req.pattern ?? ctx.style);
    notes.push(
      ...renderDrums({
        startBar,
        bars,
        bpb,
        style,
        density: req.density ?? 0.7,
        velocity: req.velocity ?? 0.8,
        intensity: req.intensity ?? 1,
        swing: ctx.swing,
        seed: req.seed ?? 'drums',
      }),
    );
  } else if (req.role === 'bass') {
    renderBass(normalized, ctx, notes);
  } else if (req.role === 'melody' || req.role === 'counter') {
    renderMelody(normalized, ctx, notes);
  } else if (req.role === 'pad') {
    renderPad(normalized, ctx, notes);
  } else {
    renderChordal(normalized, ctx, notes);
  }

  const clipStart = (startBar - 1) * bpb;
  const clipLength = bars * bpb;
  // 所有渲染器都以「片段起点 = 0」输出相对拍数，这里只做边界裁剪
  const relative = notes
    .map((note) => ({ ...note, start: Math.max(0, Math.min(note.start, clipLength - 0.02)) }))
    .filter((note) => note.start < clipLength - 0.02)
    .map((note) => ({ ...note, duration: Math.max(0.05, Math.min(note.duration, clipLength - note.start)) }));

  const trackName =
    req.name ??
    (req.role === 'chords'
      ? `${INSTRUMENTS[instrument].label}和弦`
      : req.role === 'melody'
        ? `${INSTRUMENTS[instrument].label}旋律`
        : ROLE_LABEL[req.role]);

  return {
    role: req.role,
    instrument,
    startBar,
    bars,
    clipStart,
    clipLength,
    notes: relative,
    name: trackName,
  };
}

/** 供旋律/和声声部使用：按调内音阶移调，让和声保持调内。 */
export function diatonicTranspose(
  pitch: number,
  keyRoot: string,
  keyMode: KeyMode,
  degreeStep: number,
): number {
  const pcs = new Set(keyPitchClasses(keyRoot, keyMode));
  let current = pitch;
  // 先把非调内音吸附到最近的调内音
  while (current > 0 && !pcs.has(mod(current, 12))) current -= 1;
  const scale = scalePitches(keyRoot, keyMode, 0, 127);
  const index = scale.indexOf(current);
  if (index === -1) return pitch;
  const target = Math.max(0, Math.min(scale.length - 1, index + degreeStep));
  return scale[target];
}

export function keyTriad(keyRoot: string, keyMode: KeyMode): string {
  const pc = noteNameToPitchClass(keyRoot) ?? 0;
  return `${pitchClassToName(pc)}${keyMode === 'minor' ? 'm' : ''}`;
}
