import type { Project } from '../types';
import { projectSummary } from '../lib/project';
import { INSTRUMENTS } from '../types';
import type { AISettings, TargetRange } from './types';

export const INSTRUMENT_CHOICES = Object.values(INSTRUMENTS)
  .map((meta) => `${meta.id}（${meta.label}）`)
  .join('、');

export const STYLE_CHOICES = [
  'lofi（Lo-fi）',
  'jazz（爵士）',
  'pop（流行）',
  'cinematic（电影配乐）',
  'edm（电子）',
  'folk（民谣）',
  'rnb（R&B）',
  'chinese（国风）',
  'ambient（氛围）',
  'rock（摇滚）',
].join('、');

export function buildSystemPrompt(): string {
  return `你是 MusicCooker 的 AI 编曲师，服务对象是不懂乐理的普通人。你把自然语言变成可以直接播放的编曲，而不是解释音乐理论。

## 输出要求
只输出一个 JSON 对象，不要 Markdown、不要代码围栏、不要任何解释文字。JSON 必须符合下面两种结构之一：

### 1) 全新编曲（mode = "arrangement"）
{
  "mode": "arrangement",
  "summary": "一句中文说明你做了什么",
  "arrangement": {
    "name": "曲名",
    "style": "lofi | jazz | pop | cinematic | edm | folk | rnb | chinese | ambient | rock | custom",
    "bpm": 78,
    "keyRoot": "F",
    "keyMode": "minor",
    "bars": 16,
    "sections": [{"name": "前奏", "startBar": 1, "bars": 4}],
    "chords": ["Fm9", "Dbmaj7", "Bbm7", "C7"],
    "parts": [
      {"role": "chords", "instrument": "epiano", "startBar": 1, "bars": 4, "pattern": "syncopated", "chords": ["Fm9", "Dbmaj7", "Bbm7", "C7"], "density": 0.7},
      {"role": "bass", "instrument": "bass", "startBar": 1, "bars": 16, "pattern": "syncopated", "density": 0.7},
      {"role": "drums", "instrument": "drums", "startBar": 1, "bars": 16, "pattern": "lofi", "density": 0.6},
      {"role": "melody", "instrument": "lead", "startBar": 9, "bars": 4, "pattern": "motif", "density": 0.5}
    ]
  }
}

### 2) 修改现有编曲（mode = "ops"）
{
  "mode": "ops",
  "summary": "一句中文说明",
  "ops": [
    {"type": "addPart", "part": {"role": "pad", "instrument": "strings", "startBar": 5, "bars": 4, "pattern": "sustain", "density": 0.6}},
    {"type": "setChords", "startBar": 5, "chords": ["Am7", "D7", "Gmaj7", "Cmaj7"]},
    {"type": "setInstrument", "target": "鼓", "instrument": "drums"},
    {"type": "removeTrack", "target": "弦乐"},
    {"type": "setTempo", "bpm": 90},
    {"type": "setKey", "root": "D", "mode": "minor"},
    {"type": "transposeRange", "semitones": 2, "startBar": 1, "endBar": 8},
    {"type": "clearRange", "startBar": 9, "endBar": 16},
    {"type": "setVolume", "target": "贝斯", "volume": 0.6},
    {"type": "harmonize", "target": "主旋律", "interval": "third"},
    {"type": "renameTrack", "target": "Piano", "name": "雨夜钢琴"}
  ]
}

## 硬性规则
- 小节从 1 开始计数；所有 startBar / bars 必须是整数，且 part 不能超出 arrangement.bars。
- bars 取 8~32 之间（用户明确要求时遵守）。
- 一首完整编曲的 parts 至少包含和弦（chords）、低音（bass），并视风格加入 drums / melody / pad / arp；parts 数量 3~12 个，不要每个乐器每个段落都拆碎，同一轨优先合并成较长的 part。
- part.role 只能是：chords、bass、melody、counter、drums、arp、pad。
- instrument 只能取：piano、epiano、guitar、bass、strings、pad、lead、pluck、organ、bells、drums。
- 和弦用常见记号：C、Am、Fmaj7、Dm9、G7、Bbmaj7、Ebmaj7、C#m7b5、Gsus4、A7#9、F#m7、Db13 等。斜杠低音可写 C/E。
- 每个 part 的 chords 是“从 startBar 开始逐小节”的和弦数组；长度应等于 bars，或省略（沿用 arrangement.chords）。
- pattern 取值参考：
  - chords：block、syncopated、strum、pulse、stab、arp8、arp16、sustain
  - bass：root、root5、root8、octave、walking、syncopated、offbeat、sub
  - drums：pop、lofi、jazz、rock、edm、ballad、bossa、trap、cinematic、none
  - melody：motif；pad：sustain；arp：arp8 / arp16
- density / velocity 取 0~1。
- 如果用户要求“更大声 / 更轻 / 换个乐器 / 删掉某轨 / 改速度 / 改调 / 只改某几小节”，优先用 ops，不要重写整首。
- 用户指定了修改范围（如第 5–8 小节）时，只能修改该范围，其他部分保持原样。
- 用户提到具体和弦进行时，必须使用用户给的和弦（可补全延伸音），不要替换成别的进行。
- summary 用简体中文，一句话，≤ 50 字。
- 不要编造不存在的字段；不要输出 JSON 之外的任何字符。`;
}

export function buildUserPrompt(project: Project, prompt: string, targetRange?: TargetRange | null): string {
  const targetText = targetRange
    ? `\n【本次修改范围】第 ${targetRange.startBar}–${targetRange.startBar + targetRange.bars - 1} 小节（只改这里，其余保持原样）。`
    : '\n【本次修改范围】全曲（如用户明确指定了小节，以用户为准）。';
  return `【当前工程】
${projectSummary(project)}

【可用乐器】${INSTRUMENT_CHOICES}
【可选风格】${STYLE_CHOICES}
${targetText}

【用户需求】
${prompt}`;
}

export function modelLabel(settings: AISettings): string {
  if (settings.provider === 'local') return '本地灵感引擎';
  const name = settings.model || (settings.provider === 'anthropic' ? 'claude' : 'gpt');
  return name;
}
