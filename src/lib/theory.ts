/**
 * 乐理引擎：和弦记号解析、声部排列（voice leading）、音阶与音高工具。
 * 所有音乐生成都建立在这些确定性函数之上，保证「AI 说人话，算法出好音」。
 */

import type { KeyMode } from '../types';

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function noteNameToPitchClass(name: string): number | null {
  const match = /^([A-Ga-g])([#b♯♭]{0,2})$/.exec(name.trim());
  if (!match) return null;
  const letter = match[1].toUpperCase();
  let pc = LETTER_PC[letter];
  for (const char of match[2]) {
    if (char === '#' || char === '♯') pc += 1;
    else pc -= 1;
  }
  return mod(pc, 12);
}

export function midiToPitchClass(midi: number): number {
  return mod(midi, 12);
}

export function pitchClassToName(pc: number, preferFlat = false): string {
  return (preferFlat ? FLAT_NAMES : SHARP_NAMES)[mod(pc, 12)];
}

export function midiName(midi: number, preferFlat = false): string {
  return `${pitchClassToName(midiToPitchClass(midi), preferFlat)}${Math.floor(midi / 12) - 1}`;
}

export function keyRootName(root: string): string {
  const pc = noteNameToPitchClass(root);
  if (pc === null) return 'C';
  return root.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
}

/** ---------- 和弦 ---------- */

interface QualityDef {
  intervals: number[];
  canonical: string;
}

const QUALITY_TABLE: Record<string, QualityDef> = {
  '': { intervals: [0, 4, 7], canonical: '' },
  maj: { intervals: [0, 4, 7], canonical: 'maj' },
  m: { intervals: [0, 3, 7], canonical: 'm' },
  dim: { intervals: [0, 3, 6], canonical: 'dim' },
  aug: { intervals: [0, 4, 8], canonical: 'aug' },
  sus2: { intervals: [0, 2, 7], canonical: 'sus2' },
  sus4: { intervals: [0, 5, 7], canonical: 'sus4' },
  sus: { intervals: [0, 5, 7], canonical: 'sus4' },
  '5': { intervals: [0, 7], canonical: '5' },
  '6': { intervals: [0, 4, 7, 9], canonical: '6' },
  m6: { intervals: [0, 3, 7, 9], canonical: 'm6' },
  '69': { intervals: [0, 4, 7, 9, 14], canonical: '6/9' },
  '6/9': { intervals: [0, 4, 7, 9, 14], canonical: '6/9' },
  '7': { intervals: [0, 4, 7, 10], canonical: '7' },
  maj7: { intervals: [0, 4, 7, 11], canonical: 'maj7' },
  m7: { intervals: [0, 3, 7, 10], canonical: 'm7' },
  mmaj7: { intervals: [0, 3, 7, 11], canonical: 'mMaj7' },
  dim7: { intervals: [0, 3, 6, 9], canonical: 'dim7' },
  m7b5: { intervals: [0, 3, 6, 10], canonical: 'm7b5' },
  aug7: { intervals: [0, 4, 8, 10], canonical: '7#5' },
  '7sus4': { intervals: [0, 5, 7, 10], canonical: '7sus4' },
  '9': { intervals: [0, 4, 7, 10, 14], canonical: '9' },
  maj9: { intervals: [0, 4, 7, 11, 14], canonical: 'maj9' },
  m9: { intervals: [0, 3, 7, 10, 14], canonical: 'm9' },
  add9: { intervals: [0, 4, 7, 14], canonical: 'add9' },
  madd9: { intervals: [0, 3, 7, 14], canonical: 'madd9' },
  '11': { intervals: [0, 4, 7, 10, 14, 17], canonical: '11' },
  maj11: { intervals: [0, 4, 7, 11, 14, 17], canonical: 'maj11' },
  m11: { intervals: [0, 3, 7, 10, 14, 17], canonical: 'm11' },
  '7#11': { intervals: [0, 4, 7, 10, 18], canonical: '7#11' },
  '13': { intervals: [0, 4, 7, 10, 14, 21], canonical: '13' },
  maj13: { intervals: [0, 4, 7, 11, 14, 21], canonical: 'maj13' },
  m13: { intervals: [0, 3, 7, 10, 14, 21], canonical: 'm13' },
  '7b9': { intervals: [0, 4, 7, 10, 13], canonical: '7b9' },
  '7#9': { intervals: [0, 4, 7, 10, 15], canonical: '7#9' },
  '7b5': { intervals: [0, 4, 6, 10], canonical: '7b5' },
  '7#5': { intervals: [0, 4, 8, 10], canonical: '7#5' },
  '7b13': { intervals: [0, 4, 7, 10, 20], canonical: '7b13' },
  '9sus4': { intervals: [0, 5, 7, 10, 14], canonical: '9sus4' },
  add11: { intervals: [0, 4, 7, 17], canonical: 'add11' },
  'maj7#11': { intervals: [0, 4, 7, 11, 18], canonical: 'maj7#11' },
  mmaj9: { intervals: [0, 3, 7, 11, 14], canonical: 'mMaj9' },
};

export interface ParsedChord {
  symbol: string;
  root: string;
  rootPc: number;
  bass: string | null;
  bassPc: number | null;
  intervals: number[];
  quality: string;
}

function normalizeQuality(raw: string): string {
  let q = raw
    .trim()
    .replace(/[♭]/g, 'b')
    .replace(/[♯]/g, '#')
    .replace(/[Δ∆]/g, 'maj')
    .replace(/[−–]/g, '-')
    .replace(/°|º/g, 'dim')
    .replace(/ø7?/g, 'm7b5')
    .replace(/\s+/g, '');
  if (/^M(?=\d|$)/.test(q)) q = `maj${q.slice(1)}`;
  q = q.toLowerCase();
  if (q.startsWith('-')) q = `m${q.slice(1)}`;
  if (q.startsWith('min')) q = `m${q.slice(3)}`;
  if (q.startsWith('mi')) q = `m${q.slice(2)}`;
  return q;
}

export function parseChord(input: string): ParsedChord | null {
  const text = input.trim().replace(/[♭]/g, 'b').replace(/[♯]/g, '#');
  if (!text || /^n\.?c\.?$/i.test(text) || text === '-') return null;
  const match = /^([A-Ga-g])([#b]{0,2})(.*?)(?:\/([A-Ga-g])([#b]{0,2}))?$/.exec(text);
  if (!match) return null;
  const [, letter, accidental, rawQuality, bassLetter, bassAccidental] = match;
  let rootPc = LETTER_PC[letter.toUpperCase()];
  let offset = 0;
  for (const c of accidental) offset += c === '#' ? 1 : -1;
  rootPc = mod(rootPc + offset, 12);
  const quality = normalizeQuality(rawQuality ?? '');
  const def = QUALITY_TABLE[quality] ?? QUALITY_TABLE[quality.replace(/^maj/, '')] ?? null;
  if (!def) return null;
  let bassPc: number | null = null;
  let bass: string | null = null;
  if (bassLetter) {
    bass = `${bassLetter.toUpperCase()}${bassAccidental}`;
    let pc = LETTER_PC[bassLetter.toUpperCase()];
    let bOffset = 0;
    for (const c of bassAccidental) bOffset += c === '#' ? 1 : -1;
    bassPc = mod(pc + bOffset, 12);
  }
  const root = `${letter.toUpperCase()}${accidental}`;
  return {
    symbol: `${root}${def.canonical}${bass ? `/${bass}` : ''}`,
    root,
    rootPc,
    bass,
    bassPc,
    intervals: def.intervals,
    quality: def.canonical,
  };
}

export function chordIntervals(symbol: string): number[] {
  return parseChord(symbol)?.intervals ?? [0, 4, 7];
}

export function chordPitchClasses(symbol: string): number[] {
  const chord = parseChord(symbol);
  if (!chord) return [];
  return [...new Set(chord.intervals.map((interval) => mod(chord.rootPc + interval, 12)))];
}

/** 所有可用和弦音（跨八度）。 */
export function chordTonesInRange(symbol: string, low: number, high: number): number[] {
  const pcs = new Set(chordPitchClasses(symbol));
  const tones: number[] = [];
  for (let midi = low; midi <= high; midi += 1) {
    if (pcs.has(mod(midi, 12))) tones.push(midi);
  }
  return tones;
}

const INTERVAL_PRIORITY: Record<number, number> = {
  0: 100,
  4: 94,
  3: 94,
  5: 82,
  2: 80,
  10: 84,
  11: 84,
  7: 55,
  9: 62,
  14: 70,
  13: 64,
  15: 58,
  17: 45,
  18: 48,
  6: 36,
  8: 50,
  1: 40,
  21: 60,
  20: 56,
};

function priorityForInterval(interval: number): number {
  return INTERVAL_PRIORITY[interval] ?? 30;
}

function trimVoicing(voicing: number[], maxNotes: number, rootPc: number): number[] {
  if (voicing.length <= maxNotes) return voicing;
  const notes = voicing.map((pitch) => {
    const il = mod(pitch - rootPc, 12);
    return { pitch, priority: priorityForInterval(il) };
  });
  while (notes.length > maxNotes) {
    let lowest = 0;
    for (let i = 1; i < notes.length; i += 1) {
      if (notes[i].priority < notes[lowest].priority) lowest = i;
    }
    if (lowest === 0 && notes.length > 1) {
      // 保留低音，移除次低优先级的音
      let second = 1;
      for (let i = 2; i < notes.length; i += 1) {
        if (notes[i].priority < notes[second].priority) second = i;
      }
      lowest = second;
    }
    notes.splice(lowest, 1);
  }
  return notes.map((note) => note.pitch);
}

/** 生成所有候选排列。 */
function candidateVoicings(chord: ParsedChord, low: number, high: number, maxNotes: number): number[][] {
  const pcs = [...new Set(chord.intervals.map((interval) => mod(chord.rootPc + interval, 12)))];
  const out: number[][] = [];
  const seen = new Set<string>();
  for (const startPc of pcs) {
    for (let base = low; base <= Math.min(low + 11, high); base += 1) {
      if (mod(base, 12) !== startPc) continue;
      const ordered = [...pcs].sort((a, b) => mod(a - startPc, 12) - mod(b - startPc, 12));
      let last = base - 1;
      const voicing: number[] = [];
      for (const pc of ordered) {
        let pitch = last + 1;
        while (mod(pitch, 12) !== pc) pitch += 1;
        if (pitch > high) break;
        voicing.push(pitch);
        last = pitch;
      }
      if (voicing.length < 2) continue;
      const trimmed = trimVoicing(voicing, maxNotes, chord.rootPc);
      if (trimmed.length < 2) continue;
      const key = trimmed.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function voicingScore(voicing: number[], prev: number[] | null, low: number, high: number, rootPc: number): number {
  const center = (low + high) / 2;
  const average = voicing.reduce((sum, pitch) => sum + pitch, 0) / voicing.length;
  let score = Math.abs(average - center) * 0.55;
  if (prev && prev.length > 0) {
    let motion = 0;
    for (const pitch of voicing) {
      let nearest = 48;
      for (const other of prev) nearest = Math.min(nearest, Math.abs(pitch - other));
      motion += nearest;
    }
    score += (motion / voicing.length) * 2.4;
  } else if (mod(voicing[0], 12) !== rootPc) {
    score += 4;
  }
  // 稍微偏好 3~4 个音
  score += Math.abs(voicing.length - 3.5) * 1.5;
  return score;
}

/**
 * 为和弦选择排列，并尽量靠近上一个排列（voice leading）。
 */
export function voiceChord(
  symbol: string,
  prev: number[] | null = null,
  low = 48,
  high = 76,
  maxNotes = 4,
): number[] {
  const chord = parseChord(symbol);
  if (!chord) return [];
  const candidates = candidateVoicings(chord, low, high, maxNotes);
  if (candidates.length === 0) return [];
  let best = candidates[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const score = voicingScore(candidate, prev, low, high, chord.rootPc);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/** 低音声部音高（支持斜杠和弦）。 */
export function bassPitch(symbol: string, octave = 2): number {
  const chord = parseChord(symbol);
  if (!chord) return 36;
  const targetPc = chord.bassPc ?? chord.rootPc;
  for (let midi = octave * 12; midi <= octave * 12 + 11; midi += 1) {
    if (mod(midi, 12) === targetPc) return midi;
  }
  return octave * 12;
}

/** ---------- 音阶 ---------- */

export const SCALES: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  pentatonicMajor: [0, 2, 4, 7, 9],
  pentatonicMinor: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
};

export function keyPitchClasses(keyRoot: string, mode: KeyMode): number[] {
  const rootPc = noteNameToPitchClass(keyRoot) ?? 0;
  const scale = mode === 'major' ? SCALES.major : SCALES.minor;
  return scale.map((step) => mod(rootPc + step, 12));
}

/** 指定八度区间内的音阶音高。 */
export function scalePitches(keyRoot: string, mode: KeyMode, low = 48, high = 84): number[] {
  const pcs = new Set(keyPitchClasses(keyRoot, mode));
  const pitches: number[] = [];
  for (let midi = low; midi <= high; midi += 1) {
    if (pcs.has(mod(midi, 12))) pitches.push(midi);
  }
  return pitches;
}

/** 把音阶级数（0 起）映射到 MIDI；支持负数和超出一个八度。 */
export function degreeToMidi(keyRoot: string, mode: KeyMode, degree: number, octave = 4): number {
  const scale = mode === 'major' ? SCALES.major : SCALES.minor;
  const rootPc = noteNameToPitchClass(keyRoot) ?? 0;
  const baseMidi = (octave + 1) * 12 + rootPc;
  const deg = Math.floor(degree);
  const octaveShift = Math.floor(deg / scale.length);
  const idx = mod(deg, scale.length);
  return baseMidi + octaveShift * 12 + scale[idx];
}

export function nearestChordTone(pitch: number, symbol: string, maxDistance = 6): number {
  const pcs = new Set(chordPitchClasses(symbol));
  if (pcs.size === 0) return pitch;
  for (let distance = 0; distance <= maxDistance; distance += 1) {
    if (pcs.has(mod(pitch - distance, 12))) return pitch - distance;
    if (pcs.has(mod(pitch + distance, 12))) return pitch + distance;
  }
  return pitch;
}

/** 和弦的“根音 + 五音”等低音音高，用于贝斯。 */
export function rootMidiInRange(symbol: string, low: number, high: number): number {
  const chord = parseChord(symbol);
  if (!chord) return low;
  const pcs = chord.bassPc !== null ? [chord.bassPc, chord.rootPc] : [chord.rootPc];
  const target = pcs[0];
  let best = low;
  for (let midi = low; midi <= high; midi += 1) {
    if (mod(midi, 12) === target) {
      best = midi;
      break;
    }
  }
  return best;
}

export function transposeChord(symbol: string, semitones: number, preferFlat = false): string {
  const chord = parseChord(symbol);
  if (!chord) return symbol;
  const rootPc = mod(chord.rootPc + semitones, 12);
  const bassPc = chord.bassPc === null ? null : mod(chord.bassPc + semitones, 12);
  const root = pitchClassToName(rootPc, preferFlat);
  const bass = bassPc === null ? null : pitchClassToName(bassPc, preferFlat);
  return `${root}${chord.quality}${bass ? `/${bass}` : ''}`;
}
