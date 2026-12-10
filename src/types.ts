/** 领域模型 —— 整个应用的单一事实来源。时间统一使用「拍」（quarter note beats），第 1 小节 = 第 0 拍。 */

export type InstrumentId =
  | 'piano'
  | 'epiano'
  | 'guitar'
  | 'bass'
  | 'strings'
  | 'pad'
  | 'lead'
  | 'pluck'
  | 'organ'
  | 'bells'
  | 'drums';

export type KeyMode = 'major' | 'minor';

export interface InstrumentMeta {
  id: InstrumentId;
  label: string;
  short: string;
  family: 'keys' | 'guitar' | 'bass' | 'strings' | 'synth' | 'drums';
  color: string;
  /** General MIDI program number (0-based). */
  midiProgram: number;
  /** 默认混响送量 0..1 */
  reverb: number;
  /** 默认声像 */
  pan: number;
  /** 默认音量 */
  volume: number;
  /** 适合的八度区域（MIDI） */
  range: [number, number];
}

export const INSTRUMENTS: Record<InstrumentId, InstrumentMeta> = {
  piano: {
    id: 'piano',
    label: '钢琴',
    short: 'PNO',
    family: 'keys',
    color: '#f3c078',
    midiProgram: 0,
    reverb: 0.34,
    pan: 0,
    volume: 0.82,
    range: [36, 96],
  },
  epiano: {
    id: 'epiano',
    label: '电钢琴',
    short: 'EP',
    family: 'keys',
    color: '#ee9a78',
    midiProgram: 4,
    reverb: 0.3,
    pan: -0.06,
    volume: 0.8,
    range: [40, 92],
  },
  guitar: {
    id: 'guitar',
    label: '吉他',
    short: 'GTR',
    family: 'guitar',
    color: '#e8b56c',
    midiProgram: 25,
    reverb: 0.22,
    pan: 0.12,
    volume: 0.76,
    range: [40, 88],
  },
  bass: {
    id: 'bass',
    label: '贝斯',
    short: 'BAS',
    family: 'bass',
    color: '#78cdb0',
    midiProgram: 33,
    reverb: 0.08,
    pan: 0,
    volume: 0.86,
    range: [28, 60],
  },
  strings: {
    id: 'strings',
    label: '弦乐',
    short: 'STR',
    family: 'strings',
    color: '#b79cf2',
    midiProgram: 48,
    reverb: 0.55,
    pan: 0.16,
    volume: 0.62,
    range: [36, 88],
  },
  pad: {
    id: 'pad',
    label: '氛围铺底',
    short: 'PAD',
    family: 'synth',
    color: '#8fa9f6',
    midiProgram: 89,
    reverb: 0.6,
    pan: -0.12,
    volume: 0.58,
    range: [36, 84],
  },
  lead: {
    id: 'lead',
    label: '合成主音',
    short: 'SYN',
    family: 'synth',
    color: '#f28fb3',
    midiProgram: 80,
    reverb: 0.28,
    pan: 0.05,
    volume: 0.6,
    range: [48, 96],
  },
  pluck: {
    id: 'pluck',
    label: '拨弦合成器',
    short: 'PLK',
    family: 'synth',
    color: '#79d3e2',
    midiProgram: 45,
    reverb: 0.38,
    pan: -0.18,
    volume: 0.6,
    range: [48, 96],
  },
  organ: {
    id: 'organ',
    label: '风琴',
    short: 'ORG',
    family: 'keys',
    color: '#c6d46e',
    midiProgram: 16,
    reverb: 0.35,
    pan: 0,
    volume: 0.66,
    range: [40, 88],
  },
  bells: {
    id: 'bells',
    label: '钟琴',
    short: 'BEL',
    family: 'keys',
    color: '#f0d264',
    midiProgram: 14,
    reverb: 0.5,
    pan: 0.2,
    volume: 0.55,
    range: [60, 100],
  },
  drums: {
    id: 'drums',
    label: '鼓组',
    short: 'DRM',
    family: 'drums',
    color: '#e26f6f',
    midiProgram: 0,
    reverb: 0.14,
    pan: 0,
    volume: 0.82,
    range: [35, 81],
  },
};

export const INSTRUMENT_ORDER: InstrumentId[] = [
  'piano',
  'epiano',
  'guitar',
  'bass',
  'strings',
  'pad',
  'lead',
  'pluck',
  'organ',
  'bells',
  'drums',
];

export interface Note {
  id: string;
  /** MIDI note number. */
  pitch: number;
  /** 相对于所属 clip 起点的拍数。 */
  start: number;
  /** 时长（拍）。 */
  duration: number;
  /** 力度 0..1。 */
  velocity: number;
}

export interface Clip {
  id: string;
  name: string;
  /** 绝对拍数（从全曲开头算）。 */
  start: number;
  /** 时长（拍）。 */
  length: number;
  notes: Note[];
}

export interface AudioClip {
  id: string;
  name: string;
  /** "<namespace>/<relative path>"，由 /api/assets/* 提供。 */
  assetId: string;
  /** 时间线位置（拍）。 */
  startBeat: number;
  /** 对齐/视觉长度（拍）。 */
  lengthBeats: number;
  /** 源音频裁剪起点（秒）。 */
  offsetSeconds: number;
  /** 源音频总长（秒）。 */
  sourceDuration: number;
  /** 生成/导入时的 BPM。 */
  sourceBpm: number;
  /** 片段增益（dB）。 */
  gainDb: number;
  /** 淡入（秒）。 */
  fadeIn: number;
  /** 淡出（秒）。 */
  fadeOut: number;
}

export interface AudioTrack {
  id: string;
  kind: 'audio';
  name: string;
  color: string;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  clips: AudioClip[];
}

export interface Track {
  id: string;
  name: string;
  instrument: InstrumentId;
  color: string;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  clips: Clip[];
}

export interface ChordEvent {
  id: string;
  /** 绝对拍数。 */
  start: number;
  /** 时长（拍）。 */
  length: number;
  /** 和弦记号，如 Am7、F#m7b5、Bb13。 */
  symbol: string;
}

export interface Section {
  id: string;
  name: string;
  startBar: number;
  bars: number;
}

export interface Project {
  version: 1 | 2;
  id: string;
  name: string;
  bpm: number;
  timeSignature: [number, number];
  /** 主音，如 C、F#、Bb。 */
  keyRoot: string;
  keyMode: KeyMode;
  /** 全曲小节数。 */
  bars: number;
  tracks: Track[];
  audioTracks: AudioTrack[];
  chords: ChordEvent[];
  sections: Section[];
  style: string;
  createdAt: number;
  updatedAt: number;
}

export const MAX_BARS = 128;
export const MIN_BARS = 1;
export const PPQ = 480;

export function beatsPerBar(timeSignature: [number, number]): number {
  const [num, den] = timeSignature;
  return (num * 4) / den;
}

export function projectBeats(project: Project): number {
  return project.bars * beatsPerBar(project.timeSignature);
}

export function totalBeats(project: Project): number {
  let max = projectBeats(project);
  for (const track of project.tracks) {
    for (const clip of track.clips) max = Math.max(max, clip.start + clip.length);
  }
  for (const track of project.audioTracks ?? []) {
    for (const clip of track.clips) {
      max = Math.max(max, clip.startBeat + clip.lengthBeats);
    }
  }
  for (const chord of project.chords) max = Math.max(max, chord.start + chord.length);
  return max;
}

export function midiToName(midi: number, preferFlat = false): string {
  const sharps = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const flats = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const names = preferFlat ? flats : sharps;
  const pc = ((midi % 12) + 12) % 12;
  return `${names[pc]}${Math.floor(midi / 12) - 1}`;
}

export function isBlackKey(midi: number): boolean {
  return [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);
}
