import type { InstrumentId, KeyMode } from '../types';
import type { PartRole } from '../lib/compose';

export type AIRole = PartRole;

export interface AIPart {
  role: AIRole;
  instrument?: InstrumentId;
  startBar: number;
  bars: number;
  chords?: string[];
  pattern?: string;
  density?: number;
  velocity?: number;
  octaveShift?: number;
}

export interface AISection {
  name: string;
  startBar: number;
  bars: number;
}

export interface AIArrangement {
  name?: string;
  style?: string;
  bpm?: number;
  keyRoot?: string;
  keyMode?: KeyMode;
  bars?: number;
  sections?: AISection[];
  /** 第 1 小节起的逐小节和弦 */
  chords?: string[];
  parts: AIPart[];
}

export type AIOp =
  | { type: 'addPart'; part: AIPart }
  | { type: 'removeTrack'; target: string }
  | { type: 'setInstrument'; target: string; instrument: InstrumentId }
  | { type: 'setChords'; startBar: number; chords: string[] }
  | { type: 'setTempo'; bpm: number }
  | { type: 'setKey'; root: string; mode: KeyMode }
  | { type: 'transposeRange'; semitones: number; startBar?: number; endBar?: number }
  | { type: 'clearRange'; startBar?: number; endBar?: number }
  | { type: 'setVolume'; target: string; volume: number }
  | { type: 'harmonize'; target?: string; interval?: 'third' | 'sixth' | 'octave' }
  | { type: 'renameTrack'; target: string; name: string };

export type AIMode = 'arrangement' | 'ops';

export interface AIResponse {
  mode: AIMode;
  summary: string;
  arrangement?: AIArrangement;
  ops?: AIOp[];
  source: 'local' | 'remote';
  raw?: string;
}

export interface AISettings {
  provider: 'local' | 'openai' | 'anthropic';
  baseURL: string;
  model: string;
  apiKey: string;
}

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'local',
  baseURL: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  apiKey: '',
};

export const INSTRUMENT_IDS: InstrumentId[] = [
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

export const ROLE_IDS: AIRole[] = ['chords', 'bass', 'melody', 'counter', 'drums', 'arp', 'pad'];

export interface TargetRange {
  startBar: number;
  bars: number;
}
