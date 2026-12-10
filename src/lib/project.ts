import {
  beatsPerBar,
  INSTRUMENTS,
  type AudioTrack,
  type Clip,
  type ChordEvent,
  type InstrumentId,
  type KeyMode,
  type Note,
  type Project,
  type Track,
} from '../types';
import { uid } from './util';
import { cloneAudioTracks, sanitizeAudioTrack } from './audio-project';

export function barToBeat(bar: number, timeSignature: [number, number]): number {
  return (bar - 1) * beatsPerBar(timeSignature);
}

export function beatToBar(beat: number, timeSignature: [number, number]): number {
  return beat / beatsPerBar(timeSignature) + 1;
}

export function emptyProject(overrides: Partial<Project> = {}): Project {
  const now = Date.now();
  return {
    version: 2,
    id: uid('song'),
    name: '未命名作品',
    bpm: 90,
    timeSignature: [4, 4],
    keyRoot: 'C',
    keyMode: 'major',
    bars: 16,
    tracks: [],
    audioTracks: [],
    chords: [],
    sections: [],
    style: 'custom',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function createTrack(instrument: InstrumentId, name?: string, overrides: Partial<Track> = {}): Track {
  const meta = INSTRUMENTS[instrument];
  return {
    id: uid('trk'),
    name: name ?? meta.label,
    instrument,
    color: meta.color,
    volume: meta.volume,
    pan: meta.pan,
    muted: false,
    solo: false,
    clips: [],
    ...overrides,
  };
}

export function createClip(start: number, length: number, notes: Note[], name = '片段'): Clip {
  return { id: uid('clip'), name, start, length, notes };
}

export function createChord(start: number, length: number, symbol: string): ChordEvent {
  return { id: uid('chord'), start, length, symbol };
}

export function cloneProject(project: Project): Project {
  return {
    ...project,
    timeSignature: [...project.timeSignature] as [number, number],
    tracks: project.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => ({ ...clip, notes: clip.notes.map((note) => ({ ...note })) })),
    })),
    audioTracks: cloneAudioTracks(project.audioTracks ?? []),
    chords: project.chords.map((chord) => ({ ...chord })),
    sections: project.sections.map((section) => ({ ...section })),
  };
}

export interface FlatNote {
  trackId: string;
  trackName: string;
  instrument: InstrumentId;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  pitch: number;
  start: number;
  duration: number;
  velocity: number;
}

export function flattenNotes(project: Project): FlatNote[] {
  const notes: FlatNote[] = [];
  const anySolo = project.tracks.some((track) => track.solo);
  for (const track of project.tracks) {
    const audible = !track.muted && (!anySolo || track.solo);
    if (!audible) continue;
    for (const clip of track.clips) {
      for (const note of clip.notes) {
        notes.push({
          trackId: track.id,
          trackName: track.name,
          instrument: track.instrument,
          volume: track.volume,
          pan: track.pan,
          muted: track.muted,
          solo: track.solo,
          pitch: note.pitch,
          start: clip.start + note.start,
          duration: note.duration,
          velocity: note.velocity,
        });
      }
    }
  }
  notes.sort((a, b) => a.start - b.start);
  return notes;
}

export function chordAtBeat(project: Project, beat: number): ChordEvent | null {
  let found: ChordEvent | null = null;
  for (const chord of project.chords) {
    if (chord.start <= beat + 1e-6 && chord.start + chord.length > beat + 1e-6) {
      if (!found || chord.start > found.start) found = chord;
    }
  }
  return found;
}

/** 每个小节的起始拍与和弦（用于渲染）。 */
export function chordGrid(project: Project, startBar: number, bars: number): string[] {
  const bpb = beatsPerBar(project.timeSignature);
  const result: string[] = [];
  for (let bar = startBar; bar < startBar + bars; bar += 1) {
    const chord = chordAtBeat(project, (bar - 1) * bpb);
    result.push(chord?.symbol ?? defaultChordForBar(project, bar));
  }
  return result;
}

export function defaultChordForBar(project: Project, _bar: number): string {
  return project.keyMode === 'minor' ? `${project.keyRoot}m` : project.keyRoot;
}

export function projectKeyLabel(project: Project): string {
  return `${project.keyRoot} ${project.keyMode === 'major' ? '大调' : '小调'}`;
}

export interface SectionSpan {
  name: string;
  startBar: number;
  bars: number;
}

/** 把 4/8/16 小节切成合理段落。 */
export function autoSections(totalBars: number, _style: string, names = ['前奏', '主歌', '副歌', '尾奏']): SectionSpan[] {
  if (totalBars <= 4) return [{ name: names[1] ?? '主歌', startBar: 1, bars: totalBars }];
  const slots: SectionSpan[] = [];
  let remaining = totalBars;
  let bar = 1;
  const weights = [0.18, 0.36, 0.32, 0.14];
  for (let i = 0; i < weights.length; i += 1) {
    const isLast = i === weights.length - 1;
    let bars = isLast ? remaining : Math.max(2, Math.round((totalBars * weights[i]) / 2) * 2);
    if (bars > remaining - (isLast ? 0 : 2)) bars = Math.max(1, remaining - (isLast ? 0 : 2));
    if (bars <= 0) break;
    slots.push({ name: names[i] ?? `段落 ${i + 1}`, startBar: bar, bars });
    bar += bars;
    remaining -= bars;
    if (remaining <= 0) break;
  }
  if (remaining > 0 && slots.length > 0) slots[slots.length - 1].bars += remaining;
  return slots;
}

export function ensureProjectShape(project: Project): Project {
  const bpb = beatsPerBar(project.timeSignature);
  const bars = Math.max(1, Math.round(project.bars));
  const tracks = project.tracks.map((track) => ({
    ...track,
    clips: track.clips
      .map((clip) => ({
        ...clip,
        notes: clip.notes
          .filter((note) => note.duration > 0.01 && note.pitch >= 0 && note.pitch <= 127)
          .map((note) => ({
            ...note,
            start: Math.max(0, Math.min(note.start, clip.length - 0.01)),
            duration: Math.max(0.05, Math.min(note.duration, clip.length - note.start)),
            velocity: Math.max(0.05, Math.min(1, note.velocity)),
          })),
      }))
      .filter((clip) => clip.notes.length > 0),
  }));
  const chords = project.chords
    .filter((chord) => chord.length > 0.01)
    .map((chord) => ({ ...chord, length: Math.min(chord.length, bars * bpb - chord.start) }))
    .filter((chord) => chord.length > 0.01);
  const audioTracks = (project.audioTracks ?? [])
    .map((track) => sanitizeAudioTrack(track, project.bpm))
    .filter((track): track is AudioTrack => track !== null);

  return {
    ...project,
    version: 2,
    bars,
    tracks,
    chords,
    audioTracks,
    updatedAt: typeof project.updatedAt === 'number' ? project.updatedAt : Date.now(),
  };
}

export function findTrack(project: Project, target: string): Track | undefined {
  const normalized = target.trim().toLowerCase();
  if (!normalized) return undefined;
  return (
    project.tracks.find((track) => track.id === target) ??
    project.tracks.find((track) => track.name.toLowerCase() === normalized) ??
    project.tracks.find((track) => track.name.toLowerCase().includes(normalized)) ??
    project.tracks.find((track) => INSTRUMENTS[track.instrument].label === target) ??
    project.tracks.find((track) => track.instrument === target)
  );
}

export function projectSummary(project: Project): string {
  const bpb = beatsPerBar(project.timeSignature);
  const chordLine = project.chords
    .slice(0, 16)
    .map((chord) => `${Math.round(chord.start / bpb) + 1}:${chord.symbol}`)
    .join(' ');
  const trackLines = project.tracks
    .map((track) => {
      const noteCount = track.clips.reduce((sum, clip) => sum + clip.notes.length, 0);
      return `- ${track.name}（${INSTRUMENTS[track.instrument].label}，${noteCount} 个音符）`;
    })
    .join('\n');
  return [
    `曲名：${project.name}`,
    `速度：${project.bpm} BPM；调性：${project.keyRoot} ${project.keyMode === 'major' ? '大调' : '小调'}；拍号：${project.timeSignature[0]}/${project.timeSignature[1]}；长度：${project.bars} 小节`,
    `和弦：${chordLine || '（暂无）'}`,
    `音轨：\n${trackLines || '（暂无）'}`,
  ].join('\n');
}

export function keyModeLabel(mode: KeyMode): string {
  return mode === 'major' ? '大调' : '小调';
}
