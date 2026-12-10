/** 标准 MIDI 文件（SMF Format 1）导出，可直接拖进任何 DAW。 */

import { INSTRUMENTS, PPQ, type Project } from '../types';
import { trackAudible } from './graph';

function varLen(value: number): number[] {
  let buffer = value & 0x7f;
  const bytes: number[] = [];
  while ((value >>= 7) > 0) {
    buffer <<= 8;
    buffer |= (value & 0x7f) | 0x80;
  }
  for (;;) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) buffer >>= 8;
    else break;
  }
  return bytes;
}

function metaEvent(type: number, payload: number[]): number[] {
  return [0xff, type, ...varLen(payload.length), ...payload];
}

function textEvent(type: number, text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 63;
    if (code < 128) bytes.push(code);
    else {
      // 简单 UTF-8 编码，DAW 基本都能识别
      const encoded = new TextEncoder().encode(char);
      bytes.push(...encoded);
    }
  }
  return metaEvent(type, bytes);
}

function chunk(id: string, data: number[]): number[] {
  const size = data.length;
  return [
    ...Array.from(id).map((char) => char.charCodeAt(0)),
    (size >> 24) & 0xff,
    (size >> 16) & 0xff,
    (size >> 8) & 0xff,
    size & 0xff,
    ...data,
  ];
}

const SHARP_MAJOR = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const FLAT_MAJOR = ['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'];

function keySignature(root: string, mode: 'major' | 'minor'): { sf: number; mi: number } {
  const normalized = root.replace(/♯/g, '#').replace(/♭/g, 'b');
  let sf = 0;
  const sharpIndex = SHARP_MAJOR.indexOf(normalized);
  if (sharpIndex !== -1) sf = sharpIndex;
  else {
    const flatIndex = FLAT_MAJOR.indexOf(normalized);
    if (flatIndex !== -1) sf = -(flatIndex + 1);
  }
  return { sf, mi: mode === 'minor' ? 1 : 0 };
}

interface RawEvent {
  tick: number;
  order: number;
  bytes: number[];
}

export function encodeMidi(project: Project): Uint8Array {
  const anySolo = project.tracks.some((track) => track.solo);
  const tempo = Math.round(60_000_000 / project.bpm);
  const tempoBytes = [(tempo >> 16) & 0xff, (tempo >> 8) & 0xff, tempo & 0xff];
  const [num, den] = project.timeSignature;
  const denominatorPower = Math.round(Math.log2(den));
  const signature = keySignature(project.keyRoot, project.keyMode);

  const conductor: RawEvent[] = [
    { tick: 0, order: 0, bytes: textEvent(0x03, project.name) },
    { tick: 0, order: 1, bytes: metaEvent(0x51, tempoBytes) },
    {
      tick: 0,
      order: 2,
      bytes: metaEvent(0x58, [num, denominatorPower, 24, 8]),
    },
    {
      tick: 0,
      order: 3,
      bytes: metaEvent(0x59, [signature.sf & 0xff, signature.mi]),
    },
  ];
  for (const section of project.sections) {
    const tick = Math.max(0, Math.round((section.startBar - 1) * ((num * 4) / den) * PPQ));
    conductor.push({ tick, order: 4, bytes: textEvent(0x06, section.name) });
  }

  const tracks: RawEvent[][] = [conductor];
  let channel = 0;

  for (const track of project.tracks) {
    const events: RawEvent[] = [];
    const useDrums = track.instrument === 'drums';
    if (useDrums) channel = 9;
    else {
      if (channel === 9) channel += 1;
      if (channel > 15) channel = 0;
      if (channel === 9) channel = 10;
    }
    const assigned = useDrums ? 9 : channel;
    events.push({ tick: 0, order: 0, bytes: textEvent(0x03, track.name) });
    if (!useDrums) {
      events.push({
        tick: 0,
        order: 1,
        bytes: [0xc0 | assigned, INSTRUMENTS[track.instrument].midiProgram & 0x7f],
      });
    }
    if (trackAudible(track, anySolo)) {
      for (const clip of track.clips) {
        for (const note of clip.notes) {
          const startBeat = clip.start + note.start;
          const startTick = Math.max(0, Math.round(startBeat * PPQ));
          const endTick = Math.max(startTick + 1, Math.round((startBeat + note.duration) * PPQ));
          const velocity = Math.max(1, Math.min(127, Math.round(note.velocity * 127)));
          events.push({
            tick: startTick,
            order: 2,
            bytes: [0x90 | assigned, Math.max(0, Math.min(127, note.pitch)), velocity],
          });
          events.push({
            tick: endTick,
            order: 1,
            bytes: [0x80 | assigned, Math.max(0, Math.min(127, note.pitch)), 0],
          });
        }
      }
    }
    tracks.push(events);
    if (!useDrums) channel += 1;
  }

  const trackChunks: number[][] = [];
  for (const events of tracks) {
    events.sort((a, b) => (a.tick === b.tick ? a.order - b.order : a.tick - b.tick));
    const data: number[] = [];
    let previousTick = 0;
    for (const event of events) {
      data.push(...varLen(Math.max(0, event.tick - previousTick)), ...event.bytes);
      previousTick = event.tick;
    }
    data.push(0x00, 0xff, 0x2f, 0x00);
    trackChunks.push(chunk('MTrk', data));
  }

  const trackCount = trackChunks.length;
  const headerData = [0x00, 0x01, (trackCount >> 8) & 0xff, trackCount & 0xff, (PPQ >> 8) & 0xff, PPQ & 0xff];
  const file = [...chunk('MThd', headerData), ...trackChunks.flat()];
  return new Uint8Array(file);
}

export function downloadMidi(project: Project): void {
  const bytes = encodeMidi(project);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${project.name || 'musiccooker'}.mid`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
