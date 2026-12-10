import { beatsPerBar } from '../types';

export interface BarPosition {
  bar: number;
  beat: number;
  sixteenth: number;
}

export function beatToPosition(beat: number, timeSignature: [number, number]): BarPosition {
  const bpb = beatsPerBar(timeSignature);
  const safe = Math.max(0, beat);
  const bar = Math.floor(safe / bpb) + 1;
  const inBar = safe - (bar - 1) * bpb;
  const beatIndex = Math.floor(inBar) + 1;
  const sixteenth = Math.floor((inBar % 1) * 4) + 1;
  return { bar, beat: beatIndex, sixteenth };
}

export function formatPosition(beat: number, timeSignature: [number, number]): string {
  const { bar, beat: beatIndex, sixteenth } = beatToPosition(beat, timeSignature);
  return `${String(bar).padStart(3, '0')}.${beatIndex}.${sixteenth}`;
}

export function formatSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function formatBarRange(startBar: number, bars: number): string {
  return bars <= 1 ? `第 ${startBar} 小节` : `第 ${startBar}–${startBar + bars - 1} 小节`;
}

export function pluralizeNotes(count: number): string {
  return `${count} 个音符`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function snapBeat(beat: number, snap: number): number {
  if (!snap) return beat;
  return Math.round(beat / snap) * snap;
}
