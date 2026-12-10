import type { Note } from '../types';
import { chance, seeded, type Rng } from '../lib/rng';
import { uid } from '../lib/util';

/** General MIDI 鼓组音高 */
export const DRUM = {
  kick: 36,
  rim: 37,
  snare: 38,
  clap: 39,
  hat: 42,
  footHat: 44,
  tomLow: 45,
  openHat: 46,
  tomMid: 47,
  tomHigh: 50,
  crash: 49,
  ride: 51,
  shaker: 70,
} as const;

export type DrumStyle =
  | 'pop'
  | 'lofi'
  | 'jazz'
  | 'rock'
  | 'edm'
  | 'ballad'
  | 'bossa'
  | 'trap'
  | 'cinematic'
  | 'none';

interface DrumPattern {
  kick: number[];
  snare: number[];
  hats: number[];
  openHats: number[];
  ride: number[];
  clap: number[];
  rim: number[];
  shaker: number[];
  toms: number[];
  crash: number[];
}

const EMPTY: DrumPattern = {
  kick: [],
  snare: [],
  hats: [],
  openHats: [],
  ride: [],
  clap: [],
  rim: [],
  shaker: [],
  toms: [],
  crash: [],
};

const PATTERNS: Record<DrumStyle, DrumPattern> = {
  pop: {
    ...EMPTY,
    kick: [0, 8, 10],
    snare: [4, 12],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    openHats: [14],
    crash: [0],
  },
  lofi: {
    ...EMPTY,
    kick: [0, 7, 10],
    snare: [4, 12],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    rim: [11],
    shaker: [3, 7, 15],
    crash: [],
  },
  jazz: {
    ...EMPTY,
    kick: [0],
    ride: [0, 2, 4, 6, 8, 10, 12, 14],
    snare: [],
    hats: [0, 8],
    rim: [6, 11],
  },
  rock: {
    ...EMPTY,
    kick: [0, 8, 10],
    snare: [4, 12],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    openHats: [14],
    crash: [0],
  },
  edm: {
    ...EMPTY,
    kick: [0, 4, 8, 12],
    clap: [4, 12],
    hats: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    openHats: [2, 6, 10, 14],
    crash: [0],
  },
  ballad: {
    ...EMPTY,
    kick: [0, 8],
    snare: [4, 12],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    ride: [0, 8],
    crash: [0],
  },
  bossa: {
    ...EMPTY,
    kick: [0, 6, 8, 14],
    rim: [0, 3, 6, 10, 12],
    shaker: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    hats: [],
  },
  trap: {
    ...EMPTY,
    kick: [0, 7, 10],
    snare: [8],
    hats: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    openHats: [14],
    crash: [0],
  },
  cinematic: {
    ...EMPTY,
    kick: [0, 8],
    toms: [3, 11, 15],
    crash: [0],
    hats: [0, 4, 8, 12],
  },
  none: EMPTY,
};

export interface DrumRenderOptions {
  startBar: number;
  bars: number;
  bpb: number;
  style: DrumStyle;
  density: number;
  velocity: number;
  intensity: number;
  swing: number;
  seed: number | string;
}

function stepVelocity(step: number): number {
  if (step % 4 === 0) return 1;
  if (step % 2 === 0) return 0.82;
  return 0.64;
}

export function renderDrums(options: DrumRenderOptions): Note[] {
  const { bars, bpb, density, intensity, swing } = options;
  const pattern = PATTERNS[options.style] ?? EMPTY;
  const rng: Rng = seeded(`${String(options.seed)}-drums`);
  const notes: Note[] = [];
  const base = 0;
  const stepLen = bpb / 16;
  const velocity = options.velocity * (0.7 + intensity * 0.3);

  const add = (pitch: number, step: number, vel: number, duration = 0.2) => {
    // 8 分音符反拍做 swing 推移
    let beat = step * stepLen;
    const eighth = Math.round(beat * 2) / 2;
    if (Math.abs(beat - eighth) < 1e-6 && Math.abs(eighth % 1) > 0.01) {
      beat += swing;
    }
    notes.push({
      id: uid('n'),
      pitch,
      start: base + beat,
      duration,
      velocity: Math.max(0.08, Math.min(1, vel)),
    });
  };

  for (let bar = 0; bar < bars; bar += 1) {
    const barBase = bar * bpb;
    const stepToBeat = (step: number) => barBase + step * stepLen;
    const isFirst = bar === 0;
    const isLast = bar === bars - 1;
    const sectionStart = isFirst;
    const energy = intensity * (0.85 + rng() * 0.3);

    for (const step of pattern.kick) {
      if (chance(rng, 0.05) && bar > 0) continue;
      add(DRUM.kick, stepToBeat(step) / stepLen, velocity * 1.05 * energy, 0.3);
    }
    for (const step of pattern.snare) {
      add(DRUM.snare, stepToBeat(step) / stepLen, velocity * energy, 0.2);
      if (density > 0.55 && chance(rng, 0.35)) {
        add(DRUM.snare, stepToBeat(step) / stepLen + 1, velocity * 0.2 * energy, 0.1);
      }
    }
    for (const step of pattern.hats) {
      if (pattern.hats.length === 16) {
        add(DRUM.hat, stepToBeat(step) / stepLen, velocity * stepVelocity(step) * 0.52 * energy, 0.08);
      } else if (chance(rng, 0.92)) {
        add(DRUM.hat, stepToBeat(step) / stepLen, velocity * stepVelocity(step) * 0.7 * energy, 0.1);
      }
    }
    for (const step of pattern.openHats) {
      add(DRUM.openHat, stepToBeat(step) / stepLen, velocity * 0.72 * energy, 0.3);
    }
    for (const step of pattern.ride) {
      add(DRUM.ride, stepToBeat(step) / stepLen, velocity * 0.65 * energy, 0.25);
    }
    for (const step of pattern.clap) {
      add(DRUM.clap, stepToBeat(step) / stepLen, velocity * 0.8 * energy, 0.2);
    }
    for (const step of pattern.rim) {
      if (chance(rng, 0.65 + density * 0.3)) add(DRUM.rim, stepToBeat(step) / stepLen, velocity * 0.45 * energy, 0.12);
    }
    for (const step of pattern.shaker) {
      if (chance(rng, 0.55 + density * 0.4)) add(DRUM.shaker, stepToBeat(step) / stepLen, velocity * 0.3 * energy, 0.08);
    }
    for (const step of pattern.toms) {
      add(DRUM.tomLow + (step % 3 === 0 ? 0 : 2), stepToBeat(step) / stepLen, velocity * 0.55 * energy, 0.25);
    }
    if (sectionStart && pattern.crash.length > 0) {
      add(DRUM.crash, 0, velocity * 0.7, 1.2);
    }

    // 段落最后一小节加花
    if (isLast && bars >= 2 && density > 0.3) {
      const fillSteps = [12, 13, 14, 15];
      fillSteps.forEach((step, index) => {
        const pitch = index % 2 === 0 ? DRUM.snare : DRUM.tomMid + (index % 3 === 0 ? 2 : 0);
        add(pitch, stepToBeat(step) / stepLen, velocity * (0.55 + index * 0.06), 0.15);
      });
    }
  }

  return notes;
}

export function drumStyleFor(style: string): DrumStyle {
  const known: DrumStyle[] = ['pop', 'lofi', 'jazz', 'rock', 'edm', 'ballad', 'bossa', 'trap', 'cinematic', 'none'];
  return (known.includes(style as DrumStyle) ? style : 'pop') as DrumStyle;
}
