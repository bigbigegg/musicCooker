/**
 * 本地灵感引擎：不配置任何 API Key 也能完整使用。
 * 用关键词解析 + 风格配方，把自然语言变成和 LLM 完全一致的结构化指令。
 */

import type { InstrumentId, KeyMode, Project } from '../types';
import { buildArrangement, STYLE_RECIPES } from '../lib/styles';
import { autoSections } from '../lib/project';
import { parseChord } from '../lib/theory';
import type { AIArrangement, AIPart, AIResponse, AIOp } from './types';
import type { PartRole } from '../lib/compose';

const STYLE_KEYWORDS: Array<{ style: string; words: string[] }> = [
  { style: 'lofi', words: ['lofi', 'lo-fi', '低保真', '雨夜', '夜雨', '放松', 'chill', '学习', '咖啡'] },
  { style: 'jazz', words: ['爵士', 'jazz', '摇摆', 'swing', '三重奏'] },
  { style: 'pop', words: ['流行', 'pop', '金曲', '唱歌', '歌曲'] },
  { style: 'cinematic', words: ['电影', '配乐', '史诗', 'cinematic', '管弦', '预告片'] },
  { style: 'edm', words: ['电子', 'edm', '舞曲', 'house', 'techno', '电音', '蹦迪'] },
  { style: 'folk', words: ['民谣', 'folk', '木吉他', '乡村', '篝火'] },
  { style: 'rnb', words: ['r&b', 'rnb', '节奏布鲁斯', '灵魂乐', 'soul'] },
  { style: 'chinese', words: ['国风', '古风', '中国风', '古筝', '江湖', '仙侠', '东方'] },
  { style: 'ambient', words: ['氛围', 'ambient', '冥想', '睡眠', '环境音', '治愈'] },
  { style: 'rock', words: ['摇滚', 'rock', '乐队', '失真'] },
];

interface InstrumentWord {
  words: string[];
  instrument: InstrumentId;
  role: PartRole;
  pattern?: string;
}

const INSTRUMENT_WORDS: InstrumentWord[] = [
  { words: ['电钢琴', '电钢'], instrument: 'epiano', role: 'chords' },
  { words: ['钢琴', 'piano'], instrument: 'piano', role: 'chords' },
  { words: ['木吉他', '吉他', 'guitar'], instrument: 'guitar', role: 'chords', pattern: 'strum' },
  { words: ['贝斯', '低音', 'bass'], instrument: 'bass', role: 'bass' },
  { words: ['弦乐', '小提琴', '大提琴', 'violin', 'cello'], instrument: 'strings', role: 'pad', pattern: 'sustain' },
  { words: ['铺底', 'pad', '氛围垫'], instrument: 'pad', role: 'pad', pattern: 'sustain' },
  { words: ['钟琴', '铃声', 'bell', 'bells'], instrument: 'bells', role: 'melody' },
  { words: ['琶音', 'arp'], instrument: 'pluck', role: 'arp', pattern: 'arp8' },
  { words: ['主音', '旋律', 'lead', 'solo'], instrument: 'lead', role: 'melody' },
  { words: ['风琴', 'organ'], instrument: 'organ', role: 'chords' },
  { words: ['鼓', 'drum', 'beat', '节奏'], instrument: 'drums', role: 'drums' },
];

const INSTRUMENT_LABELS: Record<InstrumentId, string> = {
  piano: '钢琴',
  epiano: '电钢琴',
  guitar: '吉他',
  bass: '贝斯',
  strings: '弦乐',
  pad: '氛围铺底',
  lead: '主旋律',
  pluck: '琶音',
  organ: '风琴',
  bells: '钟琴',
  drums: '鼓组',
};

const CN_DIGITS: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseNumber(token: string): number | null {
  if (/^\d+$/.test(token)) return Number(token);
  if (token === '十') return 10;
  if (token.includes('十')) {
    const [left, right] = token.split('十');
    const tens = left ? CN_DIGITS[left] ?? 0 : 1;
    const ones = right ? CN_DIGITS[right] ?? 0 : 0;
    return tens * 10 + ones;
  }
  if (token.length === 1 && CN_DIGITS[token] !== undefined) return CN_DIGITS[token];
  return null;
}

function detectStyle(text: string): string | undefined {
  const lower = text.toLowerCase();
  return STYLE_KEYWORDS.find((entry) => entry.words.some((word) => lower.includes(word)))?.style;
}

function detectBpm(text: string): number | undefined {
  const direct = /(\d{2,3})\s*(?:bpm|BPM|节拍\/分)/.exec(text);
  if (direct) return Number(direct[1]);
  const perMinute = /每分钟\s*(\d{2,3})\s*拍/.exec(text);
  if (perMinute) return Number(perMinute[1]);
  const speed = /速度\s*(?:改|调|设)?(?:成|到|为)?\s*(\d{2,3})/.exec(text);
  if (speed) return Number(speed[1]);
  return undefined;
}

function detectTotalBars(text: string): number | undefined {
  const stripped = text
    .replace(/第?\s*[0-9一二三四五六七八九十百]+\s*(?:到|至|-|~|—)\s*[0-9一二三四五六七八九十百]+\s*小节/g, '')
    .replace(/第\s*[0-9一二三四五六七八九十百]+\s*小节/g, '');
  const match = /(\d{1,3})\s*(?:小节|bars?|measures?)/i.exec(stripped);
  if (match) {
    const value = Number(match[1]);
    if (value >= 2) return value;
  }
  return undefined;
}

function detectKey(text: string): { root: string; mode: KeyMode } | undefined {
  const match = /([A-Ga-g])([#b♯♭]?)\s*(大调|小调|major|minor|调)/.exec(text);
  if (!match) return undefined;
  const root = `${match[1].toUpperCase()}${match[2].replace('♯', '#').replace('♭', 'b')}`;
  const mode: KeyMode = /小调|minor/.test(match[3]) ? 'minor' : 'major';
  return { root, mode };
}

interface BarRange {
  startBar: number;
  endBar: number;
}

function detectRange(text: string): BarRange | undefined {
  const unitRange = /第?\s*([0-9一二三四五六七八九十百]+)\s*小节\s*(?:到|至|[-–—−~])\s*第?\s*([0-9一二三四五六七八九十百]+)\s*小节/.exec(text);
  const range = unitRange ?? /第?\s*([0-9一二三四五六七八九十百]+)\s*(?:到|至|[-–—−~])\s*第?\s*([0-9一二三四五六七八九十百]+)\s*小节/.exec(text);
  if (range) {
    const start = parseNumber(range[1]);
    const end = parseNumber(range[2]);
    if (start && end && end >= start) return { startBar: start, endBar: end };
  }
  const from = /从\s*第?\s*([0-9一二三四五六七八九十百]+)\s*小节\s*(?:开始|起)/.exec(text);
  if (from) {
    const start = parseNumber(from[1]);
    if (start) return { startBar: start, endBar: start + 3 };
  }
  const single = /第\s*([0-9一二三四五六七八九十百]+)\s*小节/.exec(text);
  if (single) {
    const start = parseNumber(single[1]);
    if (start) return { startBar: start, endBar: start + 3 };
  }
  return undefined;
}

function detectInstruments(text: string): Array<{ instrument: InstrumentId; role: PartRole; pattern?: string; word: string }> {
  const lower = text.toLowerCase();
  const found: Array<{ instrument: InstrumentId; role: PartRole; pattern?: string; word: string }> = [];
  const used = new Set<string>();
  for (const entry of INSTRUMENT_WORDS) {
    for (const word of entry.words) {
      if (!lower.includes(word.toLowerCase())) continue;
      if (used.has(entry.instrument)) break;
      found.push({ instrument: entry.instrument, role: entry.role, pattern: entry.pattern, word });
      used.add(entry.instrument);
      break;
    }
  }
  // “弦乐铺底”是一种织体，不应再单独加一轨 pad
  if (found.some((item) => item.instrument === 'strings')) {
    const padIndex = found.findIndex((item) => item.instrument === 'pad');
    if (padIndex !== -1) found.splice(padIndex, 1);
  }
  // “钢琴琶音” = 用钢琴演奏琶音，而不是钢琴 + 拨弦
  if (/(钢琴|电钢琴)琶音/.test(text)) {
    const pluckIndex = found.findIndex((item) => item.instrument === 'pluck');
    if (pluckIndex !== -1) found.splice(pluckIndex, 1);
    const piano = found.find((item) => item.instrument === 'piano' || item.instrument === 'epiano');
    if (piano) {
      piano.role = 'arp';
      piano.pattern = 'arp8';
    }
  }
  return found;
}

function detectChordSequence(text: string): string[] {
  const matches = text.match(/\b[A-G](?:#|b)?(?:maj7|maj9|maj|m7b5|m7|m9|m6|m|dim7|dim|aug|sus4|sus2|sus|add9|add11|9sus4|7sus4|13|11|9|7|6|5)?(?:\/[A-G](?:#|b)?)?\b/g);
  if (!matches) return [];
  const chords: string[] = [];
  for (const token of matches) {
    const parsed = parseChord(token);
    if (parsed) chords.push(parsed.symbol);
  }
  return chords;
}

function detectChordProgression(text: string): string[] {
  const chords = detectChordSequence(text);
  // 至少要两个不同和弦，避免把 "C 大调" 误当成和弦进行
  return chords.length >= 2 ? chords.slice(0, 8) : [];
}

function rolePatternHint(style: string, role: PartRole, instrument: InstrumentId): string | undefined {
  if (role === 'pad' || instrument === 'strings') return 'sustain';
  if (role === 'drums') {
    return STYLE_RECIPES[style]?.layers.find((layer) => layer.role === 'drums')?.pattern ?? 'pop';
  }
  if (role === 'arp') return STYLE_RECIPES[style]?.layers.find((layer) => layer.role === 'arp')?.pattern ?? 'arp8';
  if (instrument === 'guitar') return 'strum';
  return undefined;
}

function buildCustomArrangement(
  options: {
    style: string;
    bpm: number;
    keyRoot: string;
    keyMode: KeyMode;
    bars: number;
    instruments: InstrumentId[];
    progression?: string[];
    name: string;
  },
): AIArrangement {
  const { style, bpm, keyRoot, keyMode, bars, instruments, name } = options;
  const recipe = STYLE_RECIPES[style] ?? STYLE_RECIPES.lofi;
  const fallbackChords = options.progression?.length
    ? options.progression
    : recipe.progression.map((chord) => chord);
  const chordByBar: string[] = [];
  for (let bar = 0; bar < bars; bar += 1) chordByBar.push(fallbackChords[bar % fallbackChords.length]);
  const sections = autoSections(bars, style);
  const parts: AIPart[] = [];
  const usedRoles = new Set<string>();
  for (const instrument of instruments) {
    const entry = INSTRUMENT_WORDS.find((item) => item.instrument === instrument);
    const role: PartRole = instrument === 'drums' ? 'drums' : instrument === 'bass' ? 'bass' : entry?.role ?? 'chords';
    const key = `${role}-${instrument}`;
    if (usedRoles.has(key)) continue;
    usedRoles.add(key);
    for (const section of sections) {
      parts.push({
        role,
        instrument,
        startBar: section.startBar,
        bars: section.bars,
        chords: chordByBar.slice(section.startBar - 1, section.startBar - 1 + section.bars),
        pattern: rolePatternHint(style, role, instrument),
        density: role === 'pad' ? 0.45 : 0.65,
        velocity: instrument === 'strings' || instrument === 'pad' ? 0.42 : 0.62,
      });
    }
  }
  return {
    name,
    style,
    bpm,
    keyRoot,
    keyMode,
    bars,
    sections: sections.map((section) => ({ name: section.name, startBar: section.startBar, bars: section.bars })),
    chords: chordByBar,
    parts,
  };
}

function toResponse(arrangement: AIArrangement, summary: string): AIResponse {
  return { mode: 'arrangement', summary, arrangement, source: 'local' };
}

function opsResponse(ops: AIOp[], summary: string): AIResponse {
  return { mode: 'ops', summary, ops, source: 'local' };
}

function modeLabel(mode: KeyMode): string {
  return mode === 'major' ? '大调' : '小调';
}

export function composeLocally(prompt: string, project: Project, targetRange?: { startBar: number; bars: number } | null): AIResponse {
  const text = prompt.trim();
  const detectedStyle = detectStyle(text);
  const styleRecipe = (detectedStyle && STYLE_RECIPES[detectedStyle]) || STYLE_RECIPES[project.style] || STYLE_RECIPES.lofi;
  const style = styleRecipe.id;
  const styleName = styleRecipe.label;
  const bpm = detectBpm(text);
  const key = detectKey(text);
  const explicitRange = detectRange(text);
  const totalBars = detectTotalBars(text);
  const instruments = detectInstruments(text);
  const progression = detectChordProgression(text);
  const range = explicitRange ?? (targetRange ? { startBar: targetRange.startBar, endBar: targetRange.startBar + targetRange.bars - 1 } : undefined);

  const strongArrangement = /(做一首|来一首|写一首|编一首|生成|创作|做一段|来一段|来点|整一首|new song|compose|帮我做|给我做)/i.test(text);
  const editVerb = /(改|换|删|去掉|移除|清空|清除|加|添加|加入|补|移调|转调|升|降|和声|轻|响|音量)/.test(text);

  const fullArrangement = (): AIResponse => {
    const bars = Math.max(2, Math.min(64, totalBars ?? 16));
    const arrangementBpm = Math.max(40, Math.min(220, bpm ?? styleRecipe.bpm));
    const arrangementKey = key ?? { root: styleRecipe.keyRoot, mode: styleRecipe.keyMode };
    const requestedName = /《([^》]{1,20})》/.exec(text)?.[1];
    const songName = requestedName ?? styleRecipe.songName;
    const onlyInstruments =
      /(?:只要|只用|仅有|纯|仅)/.test(text) && instruments.length > 0
        ? instruments.map((entry) => entry.instrument)
        : undefined;

    if (onlyInstruments) {
      const arrangement = buildCustomArrangement({
        style,
        bpm: arrangementBpm,
        keyRoot: arrangementKey.root,
        keyMode: arrangementKey.mode,
        bars,
        instruments: onlyInstruments,
        progression,
        name: songName,
      });
      return toResponse(
        arrangement,
        `已用 ${instruments.map((entry) => entry.word).join('、')} 编排 ${arrangementBpm} BPM 的${styleName}，共 ${bars} 小节`,
      );
    }

    const arrangement = buildArrangement(style, {
      bars,
      bpm: arrangementBpm,
      keyRoot: arrangementKey.root,
      keyMode: arrangementKey.mode,
      name: songName,
    });
    if (progression.length >= 2) {
      arrangement.chordByBar = Array.from({ length: arrangement.bars }, (_, index) => progression[index % progression.length]);
      arrangement.parts = arrangement.parts.map((part) => ({
        ...part,
        chords: arrangement.chordByBar.slice(part.startBar - 1, part.startBar - 1 + part.bars),
      }));
    }
    const aiArrangement: AIArrangement = {
      name: arrangement.name,
      style: arrangement.style,
      bpm: arrangement.bpm,
      keyRoot: arrangement.keyRoot,
      keyMode: arrangement.keyMode,
      bars: arrangement.bars,
      sections: arrangement.sections.map((section) => ({ name: section.name, startBar: section.startBar, bars: section.bars })),
      chords: arrangement.chordByBar,
      parts: arrangement.parts.map((part) => ({
        role: part.role,
        instrument: part.instrument,
        startBar: part.startBar,
        bars: part.bars,
        chords: part.chords,
        pattern: part.pattern,
        density: part.density,
        velocity: part.velocity,
        octaveShift: part.octaveShift,
      })),
    };
    return toResponse(
      aiArrangement,
      `为你做好了一首${styleName}：${arrangement.bpm} BPM · ${arrangement.keyRoot} ${modeLabel(arrangement.keyMode)} · ${arrangement.bars} 小节。可以先试听，再告诉我哪段想改。`,
    );
  };

  // 明确的“做一首歌”请求优先，避免把 "72 BPM" 误判成只改速度
  if (strongArrangement && !explicitRange) return fullArrangement();
  if (!editVerb && detectedStyle && !explicitRange) return fullArrangement();

  // 1) 删除音轨
  if (/(删掉|删除|去掉|移除|不要)/.test(text) && instruments.length > 0) {
    const ops: AIOp[] = instruments.map((entry) => ({ type: 'removeTrack', target: INSTRUMENT_LABELS[entry.instrument] }));
    return opsResponse(ops, `正在移除 ${instruments.map((item) => INSTRUMENT_LABELS[item.instrument]).join('、')}`);
  }

  // 2) 清空指定小节
  if (/(清空|清除|清掉)/.test(text) && range) {
    return opsResponse(
      [{ type: 'clearRange', startBar: range.startBar, endBar: range.endBar }],
      `正在清空第 ${range.startBar}–${range.endBar} 小节`,
    );
  }

  // 3) 速度
  if (/(?:速度|bpm|快一点|慢一点|快点|慢点)/i.test(text) && bpm !== undefined && !strongArrangement) {
    return opsResponse([{ type: 'setTempo', bpm }], `速度改为 ${bpm} BPM`);
  }

  // 4) 移调
  const transposeMatch = /(升|降)\s*(\d{1,2})\s*(?:个)?半音/.exec(text);
  if (transposeMatch) {
    const direction = transposeMatch[1] === '升' ? 1 : -1;
    const semitones = Number(transposeMatch[2]) * direction;
    return opsResponse(
      [
        {
          type: 'transposeRange',
          semitones,
          startBar: range?.startBar ?? 1,
          endBar: range?.endBar ?? project.bars,
        },
      ],
      `第 ${range?.startBar ?? 1}–${range?.endBar ?? project.bars} 小节整体${direction > 0 ? '升' : '降'} ${Math.abs(semitones)} 个半音`,
    );
  }

  // 5) 改调性
  if (/(转调|改调|换成.{0,4}调|调性|改成.{0,4}调)/.test(text) && key !== undefined) {
    return opsResponse([{ type: 'setKey', root: key.root, mode: key.mode }], `调性改为 ${key.root} ${modeLabel(key.mode)}`);
  }

  // 6) 和声
  if (/(和声|副旋律|叠一轨|铺和声)/.test(text)) {
    const interval = /六度/.test(text) ? 'sixth' : /八度/.test(text) ? 'octave' : 'third';
    return opsResponse(
      [{ type: 'harmonize', target: instruments[0]?.instrument, interval }],
      `为旋律增加${interval === 'third' ? '三度' : interval === 'sixth' ? '六度' : '八度'}下叠和声`,
    );
  }

  // 7) 指定和弦进行
  if (progression.length >= 2 && (range || /和弦|进行|换成|改成/.test(text))) {
    const startBar = range?.startBar ?? 1;
    return opsResponse(
      [{ type: 'setChords', startBar, chords: progression }],
      `把第 ${startBar} 小节起的和弦改为 ${progression.join(' · ')}`,
    );
  }

  // 8) 换乐器
  if (/(换成|改成|改为)/.test(text)) {
    const replaceIndex = Math.max(text.indexOf('换成'), text.indexOf('改成'), text.indexOf('改为'));
    const before = replaceIndex > 0 ? text.slice(0, replaceIndex) : text;
    const after = replaceIndex > 0 ? text.slice(replaceIndex) : text;
    const targetEntry = detectInstruments(before)[0];
    const newEntry = detectInstruments(after)[0];
    if (targetEntry && newEntry) {
      const targetTrack =
        project.tracks.find((track) => track.instrument === targetEntry.instrument) ??
        project.tracks.find((track) => track.name.includes(targetEntry.word));
      if (targetTrack) {
        return opsResponse(
          [{ type: 'setInstrument', target: targetTrack.name, instrument: newEntry.instrument }],
          `把「${targetTrack.name}」换成${INSTRUMENT_LABELS[newEntry.instrument]}`,
        );
      }
    }
  }

  // 9) 轻一点 / 响一点
  if (instruments.length > 0 && /(更轻|轻一点|小声|小一点|弱一点|更响|响一点|大声|大一点|重一点)/.test(text)) {
    const entry = instruments[0];
    const quieter = /(更轻|轻一点|小声|小一点|弱一点)/.test(text);
    const track = project.tracks.find((item) => item.instrument === entry.instrument);
    if (track) {
      return opsResponse(
        [{ type: 'setVolume', target: track.name, volume: quieter ? 0.42 : 0.95 }],
        `把「${track.name}」调${quieter ? '轻' : '响'}一些`,
      );
    }
  }

  // 10) 局部加乐器
  if (instruments.length > 0 && (range || /(加|添加|加入|来点|来一段|补|放一段|叠|铺)/.test(text))) {
    const startBar = range?.startBar ?? (targetRange?.startBar ?? 1);
    const endBar = range?.endBar ?? (targetRange ? targetRange.startBar + targetRange.bars - 1 : project.bars);
    const bars = Math.max(1, endBar - startBar + 1);
    const ops: AIOp[] = instruments.map((entry) => ({
      type: 'addPart',
      part: {
        role: entry.role,
        instrument: entry.instrument,
        startBar,
        bars,
        pattern: rolePatternHint(style, entry.role, entry.instrument),
        density: 0.65,
        velocity: entry.role === 'pad' ? 0.45 : 0.7,
      },
    }));
    const labels = instruments.map((entry) => INSTRUMENT_LABELS[entry.instrument]).join('、');
    return opsResponse(ops, `在第 ${startBar}–${endBar} 小节加入${labels}（${styleName}）`);
  }

  if (!strongArrangement && project.tracks.length > 0) {
    return {
      mode: 'ops',
      summary: '我还不太确定你想改哪里。可以说得更具体一点，例如“第 5–8 小节加弦乐”“整体升 2 个半音”，或者直接说“做一首爵士”。',
      ops: [],
      source: 'local',
    };
  }

  return fullArrangement();
}
