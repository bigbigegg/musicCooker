import type { InstrumentId, KeyMode, Project, Track } from '../types';
import { beatsPerBar } from '../types';
import { autoSections, createChord, createTrack, emptyProject, type SectionSpan } from './project';
import { keyTriad, renderPart, ROLE_LABEL, type PartRequest, type PartRole, type RenderContext } from './compose';
import { transposeChord } from './theory';
import { uid } from './util';

export interface ArrangementSection extends SectionSpan {
  intensity: number;
}

export interface Arrangement {
  name: string;
  style: string;
  bpm: number;
  keyRoot: string;
  keyMode: KeyMode;
  bars: number;
  sections: ArrangementSection[];
  /** 第 1 小节起的逐小节和弦 */
  chordByBar: string[];
  parts: PartRequest[];
  swing: number;
  humanize: number;
}

export interface StyleLayer {
  role: PartRole;
  instrument: InstrumentId;
  pattern?: string;
  density?: number;
  velocity?: number;
  octaveShift?: number;
  /** 起始段落索引 */
  from: number;
  /** 结束段落索引（含） */
  to: number;
}

export interface StyleRecipe {
  id: string;
  label: string;
  emoji: string;
  tagline: string;
  prompt: string;
  songName: string;
  bpm: number;
  keyRoot: string;
  keyMode: KeyMode;
  bars: number;
  progression: string[];
  sections: Array<{ name: string; bars: number; intensity: number }>;
  layers: StyleLayer[];
  swing: number;
  humanize: number;
}

export const STYLE_RECIPES: Record<string, StyleRecipe> = {
  lofi: {
    id: 'lofi',
    label: 'Lo-fi 夜雨',
    emoji: '🌧️',
    tagline: '松弛的雨夜节拍，适合写代码和发呆',
    prompt: '做一首 78 BPM 的 Lo-fi，F 小调，雨夜氛围，电钢琴 + 贝斯 + 松弛鼓组',
    songName: '夜雨 Lo-fi',
    bpm: 78,
    keyRoot: 'F',
    keyMode: 'minor',
    bars: 16,
    progression: ['Fm9', 'Dbmaj7', 'Bbm7', 'C7'],
    sections: [
      { name: '前奏', bars: 4, intensity: 0.55 },
      { name: '主歌', bars: 4, intensity: 0.85 },
      { name: '副歌', bars: 4, intensity: 1 },
      { name: '尾奏', bars: 4, intensity: 0.6 },
    ],
    layers: [
      { role: 'chords', instrument: 'epiano', pattern: 'syncopated', density: 0.66, from: 0, to: 3 },
      { role: 'pad', instrument: 'pad', pattern: 'sustain', density: 0.4, from: 0, to: 0 },
      { role: 'arp', instrument: 'pluck', pattern: 'arp8', density: 0.45, velocity: 0.42, from: 2, to: 3 },
      { role: 'bass', instrument: 'bass', pattern: 'syncopated', density: 0.7, from: 1, to: 2 },
      { role: 'drums', instrument: 'drums', pattern: 'lofi', density: 0.62, from: 1, to: 3 },
      { role: 'melody', instrument: 'lead', pattern: 'motif', density: 0.42, velocity: 0.52, from: 2, to: 2 },
    ],
    swing: 0.09,
    humanize: 0.7,
  },
  jazz: {
    id: 'jazz',
    label: '爵士三重奏',
    emoji: '🎷',
    tagline: '摇摆的钢琴、行走的贝斯和轻扫的鼓刷',
    prompt: '来一段 92 BPM 的爵士三重奏，C 小调，钢琴、行走贝斯、鼓刷',
    songName: 'After Hours',
    bpm: 92,
    keyRoot: 'C',
    keyMode: 'minor',
    bars: 16,
    progression: ['Cm9', 'Fm7', 'Bb13', 'Ebmaj7'],
    sections: [
      { name: '前奏', bars: 4, intensity: 0.5 },
      { name: '主题', bars: 4, intensity: 0.85 },
      { name: '即兴', bars: 4, intensity: 1 },
      { name: '尾声', bars: 4, intensity: 0.55 },
    ],
    layers: [
      { role: 'chords', instrument: 'piano', pattern: 'syncopated', density: 0.6, from: 0, to: 3 },
      { role: 'bass', instrument: 'bass', pattern: 'walking', density: 0.8, from: 1, to: 2 },
      { role: 'drums', instrument: 'drums', pattern: 'jazz', density: 0.55, from: 1, to: 3 },
      { role: 'melody', instrument: 'epiano', pattern: 'motif', density: 0.55, velocity: 0.6, from: 1, to: 2 },
    ],
    swing: 0.15,
    humanize: 0.9,
  },
  pop: {
    id: 'pop',
    label: '流行金曲',
    emoji: '✨',
    tagline: '明亮上口的流行编曲，副歌一键升华',
    prompt: '做一首 112 BPM 的流行歌，C 大调，钢琴、吉他、贝斯、鼓，副歌加弦乐',
    songName: '夏日信号',
    bpm: 112,
    keyRoot: 'C',
    keyMode: 'major',
    bars: 16,
    progression: ['C', 'G', 'Am', 'F'],
    sections: [
      { name: '前奏', bars: 4, intensity: 0.6 },
      { name: '主歌', bars: 4, intensity: 0.85 },
      { name: '副歌', bars: 4, intensity: 1 },
      { name: '尾奏', bars: 4, intensity: 0.55 },
    ],
    layers: [
      { role: 'chords', instrument: 'piano', pattern: 'block', density: 0.7, from: 0, to: 3 },
      { role: 'chords', instrument: 'guitar', pattern: 'strum', density: 0.5, velocity: 0.5, from: 1, to: 2 },
      { role: 'pad', instrument: 'strings', pattern: 'sustain', density: 0.5, velocity: 0.42, from: 2, to: 2 },
      { role: 'bass', instrument: 'bass', pattern: 'root8', density: 0.75, from: 1, to: 2 },
      { role: 'drums', instrument: 'drums', pattern: 'pop', density: 0.7, from: 1, to: 3 },
      { role: 'melody', instrument: 'lead', pattern: 'motif', density: 0.6, velocity: 0.6, from: 2, to: 2 },
    ],
    swing: 0,
    humanize: 0.35,
  },
  cinematic: {
    id: 'cinematic',
    label: '电影配乐',
    emoji: '🎬',
    tagline: '弦乐铺陈、钢琴琶音，像电影开场',
    prompt: '来一首 72 BPM 的电影配乐，A 小调，弦乐铺底、钢琴琶音、钟琴旋律',
    songName: '向北的旅程',
    bpm: 72,
    keyRoot: 'A',
    keyMode: 'minor',
    bars: 16,
    progression: ['Am', 'F', 'C', 'G'],
    sections: [
      { name: '引子', bars: 4, intensity: 0.4 },
      { name: '展开', bars: 4, intensity: 0.75 },
      { name: '高潮', bars: 4, intensity: 1 },
      { name: '尾声', bars: 4, intensity: 0.5 },
    ],
    layers: [
      { role: 'pad', instrument: 'pad', pattern: 'sustain', density: 0.5, velocity: 0.4, from: 0, to: 0 },
      { role: 'chords', instrument: 'piano', pattern: 'arp8', density: 0.55, velocity: 0.55, from: 1, to: 3 },
      { role: 'pad', instrument: 'strings', pattern: 'sustain', density: 0.6, velocity: 0.45, from: 2, to: 2 },
      { role: 'bass', instrument: 'bass', pattern: 'sub', density: 0.5, from: 2, to: 2 },
      { role: 'drums', instrument: 'drums', pattern: 'cinematic', density: 0.4, from: 2, to: 3 },
      { role: 'melody', instrument: 'bells', pattern: 'motif', density: 0.32, velocity: 0.45, octaveShift: 0, from: 1, to: 2 },
    ],
    swing: 0,
    humanize: 0.5,
  },
  edm: {
    id: 'edm',
    label: '电子舞曲',
    emoji: '⚡',
    tagline: '四四拍、侧链感的琶音与低音',
    prompt: '做一首 124 BPM 的电子舞曲，F 小调，铺底、琶音、四四拍鼓组',
    songName: 'Neon Drive',
    bpm: 124,
    keyRoot: 'F',
    keyMode: 'minor',
    bars: 16,
    progression: ['Fm', 'Db', 'Ab', 'Eb'],
    sections: [
      { name: '前奏', bars: 4, intensity: 0.55 },
      { name: '铺垫', bars: 4, intensity: 0.85 },
      { name: '高潮', bars: 4, intensity: 1 },
      { name: '尾声', bars: 4, intensity: 0.6 },
    ],
    layers: [
      { role: 'pad', instrument: 'pad', pattern: 'sustain', density: 0.6, velocity: 0.4, from: 0, to: 3 },
      { role: 'arp', instrument: 'pluck', pattern: 'arp16', density: 0.7, velocity: 0.45, from: 1, to: 2 },
      { role: 'drums', instrument: 'drums', pattern: 'edm', density: 0.65, from: 1, to: 3 },
      { role: 'bass', instrument: 'bass', pattern: 'offbeat', density: 0.8, from: 1, to: 2 },
      { role: 'melody', instrument: 'lead', pattern: 'motif', density: 0.45, velocity: 0.5, from: 2, to: 2 },
    ],
    swing: 0,
    humanize: 0.2,
  },
  folk: {
    id: 'folk',
    label: '民谣木吉他',
    emoji: '🌾',
    tagline: '轻轻扫弦，像在篝火边唱歌',
    prompt: '来一首 96 BPM 的民谣，G 大调，木吉他扫弦、贝斯、轻鼓',
    songName: '山谷来信',
    bpm: 96,
    keyRoot: 'G',
    keyMode: 'major',
    bars: 16,
    progression: ['G', 'D', 'Em', 'C'],
    sections: [
      { name: '前奏', bars: 4, intensity: 0.5 },
      { name: '主歌', bars: 4, intensity: 0.8 },
      { name: '副歌', bars: 4, intensity: 0.95 },
      { name: '尾声', bars: 4, intensity: 0.5 },
    ],
    layers: [
      { role: 'chords', instrument: 'guitar', pattern: 'strum', density: 0.72, velocity: 0.62, from: 0, to: 3 },
      { role: 'bass', instrument: 'bass', pattern: 'root5', density: 0.6, from: 1, to: 2 },
      { role: 'drums', instrument: 'drums', pattern: 'ballad', density: 0.4, from: 1, to: 2 },
      { role: 'melody', instrument: 'bells', pattern: 'motif', density: 0.35, velocity: 0.4, from: 2, to: 2 },
    ],
    swing: 0.03,
    humanize: 0.5,
  },
  rnb: {
    id: 'rnb',
    label: 'R&B 夜色',
    emoji: '🌙',
    tagline: '丝滑电钢琴与慵懒鼓点',
    prompt: '做一首 74 BPM 的 R&B，Db 大调，电钢琴、Sub 贝斯、慵懒鼓组',
    songName: 'Slow Motion',
    bpm: 74,
    keyRoot: 'Db',
    keyMode: 'major',
    bars: 16,
    progression: ['Dbmaj7', 'Bbm7', 'Gbmaj7', 'Ab7'],
    sections: [
      { name: '前奏', bars: 4, intensity: 0.5 },
      { name: '主歌', bars: 4, intensity: 0.8 },
      { name: '副歌', bars: 4, intensity: 1 },
      { name: '尾奏', bars: 4, intensity: 0.55 },
    ],
    layers: [
      { role: 'chords', instrument: 'epiano', pattern: 'syncopated', density: 0.65, from: 0, to: 3 },
      { role: 'pad', instrument: 'pad', pattern: 'sustain', density: 0.35, velocity: 0.35, from: 2, to: 2 },
      { role: 'bass', instrument: 'bass', pattern: 'sub', density: 0.6, from: 1, to: 2 },
      { role: 'drums', instrument: 'drums', pattern: 'trap', density: 0.5, from: 1, to: 3 },
      { role: 'melody', instrument: 'epiano', pattern: 'motif', density: 0.35, velocity: 0.45, from: 2, to: 2 },
    ],
    swing: 0.06,
    humanize: 0.7,
  },
  chinese: {
    id: 'chinese',
    label: '国风意境',
    emoji: '🏮',
    tagline: '拨弦如古筝，弦乐铺成山水',
    prompt: '做一首 80 BPM 的国风纯音乐，D 小调，拨弦、弦乐铺底、钟琴',
    songName: '青衫渡',
    bpm: 80,
    keyRoot: 'D',
    keyMode: 'minor',
    bars: 16,
    progression: ['Dm', 'Bb', 'F', 'C'],
    sections: [
      { name: '引子', bars: 4, intensity: 0.45 },
      { name: '起势', bars: 4, intensity: 0.75 },
      { name: '展开', bars: 4, intensity: 0.95 },
      { name: '收束', bars: 4, intensity: 0.5 },
    ],
    layers: [
      { role: 'chords', instrument: 'pluck', pattern: 'arp8', density: 0.5, velocity: 0.55, from: 0, to: 3 },
      { role: 'pad', instrument: 'strings', pattern: 'sustain', density: 0.4, velocity: 0.35, from: 1, to: 2 },
      { role: 'bass', instrument: 'bass', pattern: 'sub', density: 0.4, from: 2, to: 2 },
      { role: 'drums', instrument: 'drums', pattern: 'cinematic', density: 0.3, from: 2, to: 3 },
      { role: 'melody', instrument: 'bells', pattern: 'motif', density: 0.35, velocity: 0.42, from: 1, to: 2 },
    ],
    swing: 0,
    humanize: 0.6,
  },
  ambient: {
    id: 'ambient',
    label: '氛围空间',
    emoji: '🫧',
    tagline: '没有鼓点，只有缓慢流动的和声',
    prompt: '做一首 60 BPM 的氛围音乐，C 大调，铺底和弦、钟琴点缀，不要鼓',
    songName: '云层之上',
    bpm: 58,
    keyRoot: 'C',
    keyMode: 'major',
    bars: 16,
    progression: ['Cmaj7', 'Am7', 'Fmaj7', 'G6'],
    sections: [
      { name: '漂浮', bars: 6, intensity: 0.5 },
      { name: '展开', bars: 5, intensity: 0.75 },
      { name: '回响', bars: 5, intensity: 0.55 },
    ],
    layers: [
      { role: 'pad', instrument: 'pad', pattern: 'sustain', density: 0.6, velocity: 0.38, from: 0, to: 2 },
      { role: 'chords', instrument: 'epiano', pattern: 'block', density: 0.3, velocity: 0.35, from: 1, to: 2 },
      { role: 'melody', instrument: 'bells', pattern: 'motif', density: 0.22, velocity: 0.35, from: 0, to: 2 },
    ],
    swing: 0,
    humanize: 0.8,
  },
  rock: {
    id: 'rock',
    label: '独立摇滚',
    emoji: '🎸',
    tagline: '扫弦、滚奏鼓点，能量拉满',
    prompt: '来一首 126 BPM 的摇滚，E 小调，吉他扫弦、贝斯、摇滚鼓组',
    songName: '逆风',
    bpm: 126,
    keyRoot: 'E',
    keyMode: 'minor',
    bars: 16,
    progression: ['Em', 'C', 'G', 'D'],
    sections: [
      { name: '前奏', bars: 4, intensity: 0.6 },
      { name: '主歌', bars: 4, intensity: 0.85 },
      { name: '副歌', bars: 4, intensity: 1 },
      { name: '尾奏', bars: 4, intensity: 0.7 },
    ],
    layers: [
      { role: 'chords', instrument: 'guitar', pattern: 'strum', density: 0.72, velocity: 0.7, from: 0, to: 3 },
      { role: 'bass', instrument: 'bass', pattern: 'root8', density: 0.75, from: 1, to: 3 },
      { role: 'drums', instrument: 'drums', pattern: 'rock', density: 0.7, from: 1, to: 3 },
      { role: 'melody', instrument: 'lead', pattern: 'motif', density: 0.45, velocity: 0.6, from: 2, to: 2 },
    ],
    swing: 0,
    humanize: 0.3,
  },
};

export const STYLE_LIST = Object.values(STYLE_RECIPES);

const KEY_PREFER_FLAT = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']);

function planSections(recipe: StyleRecipe, totalBars: number): ArrangementSection[] {
  const baseTotal = recipe.sections.reduce((sum, section) => sum + section.bars, 0);
  if (totalBars === baseTotal) {
    let start = 1;
    return recipe.sections.map((section) => {
      const planned = { ...section, startBar: start };
      start += section.bars;
      return planned;
    });
  }
  const ratio = totalBars / baseTotal;
  const result: ArrangementSection[] = [];
  let remaining = totalBars;
  recipe.sections.forEach((section, index) => {
    const isLast = index === recipe.sections.length - 1;
    let bars = isLast ? remaining : Math.max(1, Math.round(section.bars * ratio));
    if (bars > remaining) bars = remaining;
    if (!isLast && remaining - bars < 1) bars = Math.max(1, remaining - 1);
    result.push({ name: section.name, bars, intensity: section.intensity, startBar: totalBars - remaining + 1 });
    remaining -= bars;
  });
  if (remaining > 0) result[result.length - 1].bars += remaining;
  for (let i = 0; i < result.length; i += 1) {
    result[i].startBar = i === 0 ? 1 : result[i - 1].startBar + result[i - 1].bars;
  }
  return result;
}

export interface ArrangementOptions {
  bars?: number;
  bpm?: number;
  keyRoot?: string;
  keyMode?: KeyMode;
  name?: string;
  /** 只保留某些乐器（用户明确指定时） */
  instruments?: InstrumentId[];
  /** 叠加段落，默认满编 */
  arrangeDensity?: number;
}

function semitoneDistance(fromRoot: string, toRoot: string): number {
  const base: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const parse = (root: string) => {
    const match = /^([A-Ga-g])([#b]?)/.exec(root.trim());
    if (!match) return 0;
    return (base[match[1].toUpperCase()] + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0) + 12) % 12;
  };
  const diff = parse(toRoot) - parse(fromRoot);
  return ((diff + 18) % 12) - 6;
}

/** 依据风格配方构建完整编曲。 */
export function buildArrangement(recipeId: string, options: ArrangementOptions = {}): Arrangement {
  const recipe = STYLE_RECIPES[recipeId] ?? STYLE_RECIPES.lofi;
  const bars = Math.max(2, Math.min(64, Math.round(options.bars ?? recipe.bars)));
  const bpm = Math.max(40, Math.min(220, Math.round(options.bpm ?? recipe.bpm)));
  const keyRoot = options.keyRoot ?? recipe.keyRoot;
  const keyMode = options.keyMode ?? recipe.keyMode;
  const offset = semitoneDistance(recipe.keyRoot, keyRoot);
  const preferFlat = KEY_PREFER_FLAT.has(keyRoot);
  const sections = planSections(recipe, bars);
  const chordByBar: string[] = [];
  for (let bar = 0; bar < bars; bar += 1) {
    const base = recipe.progression[bar % recipe.progression.length];
    chordByBar.push(offset === 0 ? base : transposeChord(base, offset, preferFlat));
  }
  const parts: PartRequest[] = [];
  for (const layer of recipe.layers) {
    if (options.instruments && options.instruments.length > 0 && !options.instruments.includes(layer.instrument)) {
      continue;
    }
    for (let sectionIndex = layer.from; sectionIndex <= layer.to && sectionIndex < sections.length; sectionIndex += 1) {
      const section = sections[sectionIndex];
      if (section.bars <= 0 || section.startBar > bars) continue;
      const partBars = Math.min(section.bars, bars - section.startBar + 1);
      parts.push({
        role: layer.role,
        instrument: layer.instrument,
        pattern: layer.pattern,
        density: (layer.density ?? 0.65) * (0.82 + section.intensity * 0.18),
        velocity: layer.velocity,
        octaveShift: layer.octaveShift,
        startBar: section.startBar,
        bars: partBars,
        chords: chordByBar.slice(section.startBar - 1, section.startBar - 1 + partBars),
        intensity: section.intensity,
        seed: `${recipe.id}-${layer.role}-${layer.instrument}-${sectionIndex}`,
      });
    }
  }
  return {
    name: options.name ?? recipe.songName,
    style: recipe.id,
    bpm,
    keyRoot,
    keyMode,
    bars,
    sections,
    chordByBar,
    parts,
    swing: recipe.swing,
    humanize: recipe.humanize,
  };
}

export function arrangementContext(arrangement: Arrangement): RenderContext {
  return {
    keyRoot: arrangement.keyRoot,
    keyMode: arrangement.keyMode,
    timeSignature: [4, 4],
    style: arrangement.style,
    swing: arrangement.swing,
    humanize: arrangement.humanize,
    chordAtBar: (bar) => arrangement.chordByBar[bar - 1] ?? keyTriad(arrangement.keyRoot, arrangement.keyMode),
  };
}

export function arrangementToProject(arrangement: Arrangement): Project {
  const project = emptyProject({
    name: arrangement.name,
    bpm: arrangement.bpm,
    keyRoot: arrangement.keyRoot,
    keyMode: arrangement.keyMode,
    bars: arrangement.bars,
    style: arrangement.style,
  });
  const bpb = beatsPerBar(project.timeSignature);
  const ctx = arrangementContext(arrangement);
  const trackByInstrument = new Map<InstrumentId, Track>();
  const partOrder: PartRole[] = ['chords', 'pad', 'arp', 'bass', 'drums', 'melody', 'counter'];

  const sortedParts = [...arrangement.parts].sort((a, b) => {
    const orderA = partOrder.indexOf(a.role);
    const orderB = partOrder.indexOf(b.role);
    if (orderA !== orderB) return orderA - orderB;
    return a.startBar - b.startBar;
  });

  for (const part of sortedParts) {
    const render = renderPart(part, ctx);
    if (!render.notes.length) continue;
    let track = trackByInstrument.get(render.instrument);
    if (!track) {
      track = createTrack(render.instrument);
      if (part.role === 'pad' || part.role === 'arp') track.volume = 0.55;
      trackByInstrument.set(render.instrument, track);
      project.tracks.push(track);
    }
    const section = arrangement.sections.find(
      (item) => part.startBar >= item.startBar && part.startBar < item.startBar + item.bars,
    );
    track.clips.push({
      id: uid('clip'),
      name: `${ROLE_LABEL[part.role]} · ${section?.name ?? `第 ${part.startBar} 小节`}`,
      start: render.clipStart,
      length: render.clipLength,
      notes: render.notes,
    });
  }

  // 音量修正：多轨叠加时避免爆音
  for (const track of project.tracks) {
    if (track.volume === undefined || Number.isNaN(track.volume)) track.volume = 0.7;
  }

  for (let bar = 0; bar < arrangement.bars; bar += 1) {
    project.chords.push(createChord(bar * bpb, bpb, arrangement.chordByBar[bar]));
  }
  project.sections = arrangement.sections.map((section) => ({
    id: uid('sec'),
    name: section.name,
    startBar: section.startBar,
    bars: section.bars,
  }));
  project.updatedAt = Date.now();
  return project;
}

/** 新用户首次进入时的示例项目。 */
export function createDemoProject(): Project {
  const arrangement = buildArrangement('lofi', { bars: 16, name: '夜雨 Lo-fi' });
  const project = arrangementToProject(arrangement);
  project.chords = project.chords.slice(0, 16);
  return project;
}

export function defaultSections(bars: number, style: string): SectionSpan[] {
  return autoSections(bars, style).map((section) => ({ ...section }));
}
