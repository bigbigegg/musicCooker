import { INSTRUMENTS, type InstrumentId, type KeyMode } from '../types';
import { parseChord } from '../lib/theory';
import { MAX_BARS } from '../types';
import { INSTRUMENT_IDS, ROLE_IDS, type AIArrangement, type AIMode, type AIOp, type AIPart, type AIResponse, type AIRole } from './types';

export class AIFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIFormatError';
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function asString(value: unknown, maxLength = 120): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function asInstrument(value: unknown): InstrumentId | undefined {
  if (typeof value !== 'string') return undefined;
  return INSTRUMENT_IDS.includes(value as InstrumentId) ? (value as InstrumentId) : undefined;
}

function asRole(value: unknown): AIRole | null {
  if (typeof value !== 'string') return null;
  return ROLE_IDS.includes(value as AIRole) ? (value as AIRole) : null;
}

function asKeyMode(value: unknown): KeyMode | undefined {
  if (value === 'major' || value === 'minor') return value;
  if (value === '大调') return 'major';
  if (value === '小调') return 'minor';
  return undefined;
}

export function normalizeRoot(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^([A-Ga-g])([#b♯♭]?)$/.exec(value.trim());
  if (!match) return null;
  return `${match[1].toUpperCase()}${match[2].replace('♯', '#').replace('♭', 'b')}`;
}

function sanitizeChords(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const chords = value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0 && item.length <= 24 && parseChord(item) !== null)
    .slice(0, 64);
  return chords.length > 0 ? chords : undefined;
}

function sanitizePart(raw: unknown, totalBars: number, defaultStart = 1): AIPart | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const role = asRole(record.role);
  if (!role) return null;
  const startBar = Math.round(clampNumber(record.startBar ?? record.bar ?? defaultStart, 1, totalBars, defaultStart));
  const bars = Math.round(clampNumber(record.bars ?? record.length, 1, Math.max(1, totalBars - startBar + 1), totalBars));
  const instrument = asInstrument(record.instrument);
  const pattern = asString(record.pattern, 32) ?? undefined;
  const density = record.density === undefined ? undefined : clampNumber(record.density, 0.05, 1, 0.65);
  const velocity = record.velocity === undefined ? undefined : clampNumber(record.velocity, 0.05, 1, 0.7);
  const octaveShift = record.octaveShift === undefined ? undefined : Math.round(clampNumber(record.octaveShift, -2, 2, 0));
  return {
    role,
    instrument,
    startBar,
    bars,
    chords: sanitizeChords(record.chords),
    pattern,
    density,
    velocity,
    octaveShift,
  };
}

function sanitizeSections(value: unknown, totalBars: number): AIArrangement['sections'] {
  if (!Array.isArray(value)) return undefined;
  const sections: NonNullable<AIArrangement['sections']> = [];
  let cursor = 1;
  for (const item of value.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const name = asString(record.name, 24) ?? `段落 ${sections.length + 1}`;
    const startBar = Math.round(clampNumber(record.startBar ?? cursor, 1, totalBars, cursor));
    const bars = Math.round(clampNumber(record.bars ?? 4, 1, totalBars - startBar + 1, 4));
    sections.push({ name, startBar, bars });
    cursor = startBar + bars;
    if (cursor > totalBars) break;
  }
  return sections.length ? sections : undefined;
}

function sanitizeArrangement(raw: unknown): AIArrangement | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const bars = Math.round(clampNumber(record.bars, 2, Math.min(MAX_BARS, 64), 16));
  const partsRaw = Array.isArray(record.parts) ? record.parts : [];
  const parts: AIPart[] = [];
  for (const item of partsRaw.slice(0, 24)) {
    const part = sanitizePart(item, bars);
    if (!part) continue;
    if (part.instrument === 'drums' && part.role !== 'drums') part.role = 'drums';
    parts.push(part);
  }
  if (parts.length === 0) return null;
  const keyRoot = normalizeRoot(record.keyRoot ?? record.key) ?? 'C';
  const keyMode = asKeyMode(record.keyMode ?? (typeof record.key === 'string' && /小|minor/.test(record.key) ? 'minor' : undefined)) ?? 'major';
  const chords = sanitizeChords(record.chords);
  return {
    name: asString(record.name, 40) ?? undefined,
    style: asString(record.style, 24) ?? 'custom',
    bpm: Math.round(clampNumber(record.bpm, 40, 220, 96)),
    keyRoot,
    keyMode,
    bars,
    sections: sanitizeSections(record.sections, bars),
    chords,
    parts,
  };
}

function sanitizeOp(raw: unknown): AIOp | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const type = asString(record.type, 24);
  switch (type) {
    case 'addPart': {
      const part = sanitizePart(record.part, MAX_BARS);
      if (!part) return null;
      return { type: 'addPart', part };
    }
    case 'removeTrack': {
      const target = asString(record.target);
      return target ? { type: 'removeTrack', target } : null;
    }
    case 'setInstrument': {
      const target = asString(record.target);
      const instrument = asInstrument(record.instrument);
      return target && instrument ? { type: 'setInstrument', target, instrument } : null;
    }
    case 'setChords': {
      const startBar = Math.round(clampNumber(record.startBar, 1, MAX_BARS, 1));
      const chords = sanitizeChords(record.chords);
      return chords ? { type: 'setChords', startBar, chords } : null;
    }
    case 'setTempo': {
      const bpm = Math.round(clampNumber(record.bpm, 40, 220, 96));
      return { type: 'setTempo', bpm };
    }
    case 'setKey': {
      const root = normalizeRoot(record.root ?? record.key);
      const mode = asKeyMode(record.mode) ?? 'major';
      return root ? { type: 'setKey', root, mode } : null;
    }
    case 'transposeRange': {
      const semitones = Math.round(clampNumber(record.semitones ?? record.semitones_, -12, 12, 0));
      if (semitones === 0) return null;
      const startBar = Math.round(clampNumber(record.startBar, 1, MAX_BARS, 1));
      const endBar = Math.round(clampNumber(record.endBar, startBar, MAX_BARS, MAX_BARS));
      return { type: 'transposeRange', semitones, startBar, endBar };
    }
    case 'clearRange': {
      const startBar = Math.round(clampNumber(record.startBar, 1, MAX_BARS, 1));
      const endBar = Math.round(clampNumber(record.endBar, startBar, MAX_BARS, MAX_BARS));
      return { type: 'clearRange', startBar, endBar };
    }
    case 'setVolume': {
      const target = asString(record.target);
      const volume = clampNumber(record.volume, 0, 1, 0.8);
      return target ? { type: 'setVolume', target, volume } : null;
    }
    case 'harmonize': {
      const target = asString(record.target) ?? undefined;
      const intervalRaw = asString(record.interval, 12);
      const interval = intervalRaw === 'sixth' || intervalRaw === 'octave' ? intervalRaw : 'third';
      return { type: 'harmonize', target, interval };
    }
    case 'renameTrack': {
      const target = asString(record.target);
      const name = asString(record.name, 40);
      return target && name ? { type: 'renameTrack', target, name } : null;
    }
    default:
      return null;
  }
}

/** 从任意模型输出里提取 JSON（容忍 ```json 围栏和前后闲聊）。 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1] : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new AIFormatError('模型没有返回 JSON 结构，请重试或换个说法。');
  }
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new AIFormatError('模型返回的 JSON 无法解析，请重试。');
  }
}

export function sanitizeAIResponse(input: unknown, source: AIResponse['source'] = 'remote'): AIResponse {
  if (!input || typeof input !== 'object') throw new AIFormatError('AI 返回格式不正确。');
  const record = input as Record<string, unknown>;
  const summary = asString(record.summary, 160) ?? '已更新编曲';
  const rawMode = asString(record.mode, 16);
  const opsRaw = Array.isArray(record.ops) ? record.ops : [];
  const ops = opsRaw.map(sanitizeOp).filter((op): op is AIOp => op !== null).slice(0, 20);
  const arrangement = sanitizeArrangement(record.arrangement);

  let mode: AIMode | null = rawMode === 'ops' || rawMode === 'arrangement' ? rawMode : null;
  if (!mode) mode = arrangement && (!ops.length || rawMode === 'arrangement') ? 'arrangement' : 'ops';
  if (mode === 'arrangement' && !arrangement) {
    throw new AIFormatError('AI 没有给出完整的编曲方案（arrangement.parts 为空）。');
  }
  if (mode === 'ops' && ops.length === 0) {
    throw new AIFormatError('AI 没有给出可执行的编辑操作（ops 为空）。');
  }
  return {
    mode,
    summary,
    arrangement: arrangement ?? undefined,
    ops: ops.length ? ops : undefined,
    source,
  };
}

export function parseAIResponseText(text: string, source: AIResponse['source'] = 'remote'): AIResponse {
  const response = sanitizeAIResponse(extractJson(text), source);
  response.raw = text;
  return response;
}

export function describeInstrument(instrument: InstrumentId | undefined): string {
  return instrument ? INSTRUMENTS[instrument].label : '乐器';
}
