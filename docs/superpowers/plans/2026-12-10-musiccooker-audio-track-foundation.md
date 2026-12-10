# MusicCooker 阶段 1：音频轨地基 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 MusicCooker 支持导入 WAV、在时间线显示波形、播放/裁剪/音量/静音/淡入淡出/导出，并把工程格式升级到 v2，同时不改变现有 MIDI 行为。

**Architecture:** `project.tracks` 继续只放 MIDI；新增 `project.audioTracks` 放音频轨和 `AudioClip`。音频文件通过 Node 服务落盘到 `data/generated/imports/`，由 `/api/assets/*` 提供。播放与离线导出在现有 Web Audio 图上增加 `AudioBufferSourceNode`，与合成器轨共用 transport 和轨道总线。

**Tech Stack:** React 19、TypeScript strict、Vite、Web Audio API、Node HTTP server、vitest。

## Global Constraints

- 工程格式版本：新工程写 `version: 2`；读取/导入 v1 时迁移，补 `audioTracks: []`。
- `project.tracks` 只放 MIDI 轨；AI 编曲、钢琴卷帘、MIDI 导出不得需要理解音频轨。
- 音频片段位置用拍（`startBeat`、`lengthBeats`），源偏移用秒（`offsetSeconds`）。
- 播放速率：`playbackRate = project.bpm / sourceBpm`。
- 音频轨默认混响发送为 0。
- 有音频轨时离线导出 48kHz，否则保持 44.1kHz。
- `assetId` 形如 `<namespace>/<relative path>`；服务端必须拒绝绝对路径、`..`、空段和越界路径。
- 阶段 1 不实现 ACE-Step 生成、Demucs、乐器展开。
- 所有命令在 `/Users/zhongpao/github/MusicCooker` 下执行。

## File Structure

- `src/types.ts` — `AudioClip`/`AudioTrack`/`Project.audioTracks`/`totalBeats`。
- `src/lib/audio-project.ts` — 音频轨与片段的创建、清洗、克隆、增删改。
- `src/audio/audio-schedule.ts` — 纯函数：片段调度计划、迟到修正、增益包络、音频签名。
- `src/audio/assets.ts` — 资产 URL、ArrayBuffer 缓存、解码、波形峰值。
- `src/components/useAudioPeaks.ts` — 波形峰值 React hook。
- `src/components/AudioClipView.tsx` — 音频片段波形/拖动/裁剪。
- `src/components/AudioTrackHeader.tsx` — 音频轨头。
- `src/components/AudioInspector.tsx` — 音频片段检查器。
- `src/lib/audio-import.ts` — 上传/解析导入文件、构造音频轨。
- `server/asset-path.mjs` — 资产路径校验（纯函数，可单测）。
- `server/index.mjs` — 资产上传/下载路由。
- `src/audio/engine.ts`、`src/audio/export.ts` — 播放与离线混音。
- `src/components/Arrangement.tsx`、`src/components/TopBar.tsx`、`src/App.tsx`、`src/styles.css` — UI 接入。

---

### Task 1: 工程 v2 与音频数据模型

**Files:**
- Modify: `src/types.ts`
- Create: `src/lib/audio-project.ts`
- Modify: `src/lib/project.ts`
- Modify: `src/state/persistence.ts`
- Modify: `src/state/library.ts`
- Modify: `src/ai/apply.ts`
- Test: `tests/audio-model.test.ts`

**Interfaces:**
- Consumes: existing `Project`、`Track`、`Clip`、`beatsPerBar`。
- Produces: `AudioClip`、`AudioTrack`、`Project.audioTracks`、`sanitizeAudioClip`、`sanitizeAudioTrack`、`createAudioTrack`、`createAudioClip`、`cloneAudioTracks`、`findAudioClip`、`addAudioTrack`、`updateAudioTrack`、`updateAudioClip`、`removeAudioTrack`、`removeAudioClip`。

- [ ] **Step 1: 写失败测试**

Create `tests/audio-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { emptyProject, ensureProjectShape } from '../src/lib/project';
import { totalBeats, type Project } from '../src/types';
import { sanitizeAudioClip, sanitizeAudioTrack } from '../src/lib/audio-project';

describe('audio project model', () => {
  it('creates v2 projects with an empty audioTracks array', () => {
    const project = emptyProject();
    expect(project.version).toBe(2);
    expect(project.audioTracks).toEqual([]);
  });

  it('migrates a v1 project shape', () => {
    const raw = { ...emptyProject(), version: 1 } as Record<string, unknown>;
    delete raw.audioTracks;
    const shaped = ensureProjectShape(raw as unknown as Project);
    expect(shaped.version).toBe(2);
    expect(shaped.audioTracks).toEqual([]);
  });

  it('counts audio clips in totalBeats', () => {
    const project = emptyProject({ bars: 4 });
    project.audioTracks.push({
      id: 'a1',
      kind: 'audio',
      name: 'vocals',
      color: '#f472b6',
      volume: 1,
      pan: 0,
      muted: false,
      solo: false,
      clips: [
        {
          id: 'c1',
          name: 'vocals',
          assetId: 'imports/x/vocals.wav',
          startBeat: 8,
          lengthBeats: 20,
          offsetSeconds: 0,
          sourceDuration: 30,
          sourceBpm: 90,
          gainDb: 0,
          fadeIn: 0,
          fadeOut: 0,
        },
      ],
    });
    expect(totalBeats(project)).toBe(28);
  });

  it('sanitizes invalid audio clips and clamps offsets', () => {
    const clip = sanitizeAudioClip(
      {
        id: 'c1',
        assetId: 'imports/x/v.wav',
        startBeat: -2,
        lengthBeats: 0,
        sourceDuration: 10,
        sourceBpm: 0,
        offsetSeconds: 99,
        gainDb: 100,
        fadeIn: -1,
        fadeOut: -1,
      },
      90,
    );
    expect(clip).not.toBeNull();
    expect(clip!.startBeat).toBe(0);
    expect(clip!.lengthBeats).toBeGreaterThan(0);
    expect(clip!.sourceBpm).toBe(90);
    expect(clip!.offsetSeconds).toBeLessThanOrEqual(9.95);
    expect(clip!.gainDb).toBe(12);
    expect(clip!.fadeIn).toBe(0);
  });

  it('sanitizes audio tracks and drops invalid clips', () => {
    const track = sanitizeAudioTrack(
      {
        id: 'a1',
        name: 'guitar',
        volume: 9,
        pan: -4,
        clips: [{ id: '', assetId: '' }, { id: 'c1', assetId: 'imports/x/g.wav', sourceDuration: 5, sourceBpm: 120 }],
      } as never,
      120,
    );
    expect(track).not.toBeNull();
    expect(track!.kind).toBe('audio');
    expect(track!.volume).toBe(1.3);
    expect(track!.pan).toBe(-1);
    expect(track!.clips).toHaveLength(1);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/audio-model.test.ts`
Expected: FAIL（`audioTracks`/`AudioTrack`/`audio-project` 不存在）。

- [ ] **Step 3: 在 `src/types.ts` 增加音频类型并更新 Project**

在 `Clip` 接口之后加入：

```ts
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
```

把 `Project` 的 `version` 改为 `1 | 2`，并在 `tracks: Track[]` 后加入：

```ts
  audioTracks: AudioTrack[];
```

在 `totalBeats` 的循环后加入：

```ts
  for (const track of project.audioTracks ?? []) {
    for (const clip of track.clips) {
      max = Math.max(max, clip.startBeat + clip.lengthBeats);
    }
  }
```

- [ ] **Step 4: 创建 `src/lib/audio-project.ts`**

```ts
import type { AudioClip, AudioTrack, Project } from '../types';
import { clamp, uid } from './util';

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function touch(project: Project, patch: Partial<Project>): Project {
  return { ...project, ...patch, updatedAt: Date.now() };
}

export function audioClipEndBeat(clip: AudioClip): number {
  return clip.startBeat + clip.lengthBeats;
}

export function sanitizeAudioClip(
  raw: Partial<AudioClip> | null | undefined,
  fallbackBpm: number,
): AudioClip | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.assetId !== 'string' || !raw.assetId) return null;

  const sourceBpm = Math.max(20, finite(raw.sourceBpm, fallbackBpm));
  const sourceDuration = Math.max(0.05, finite(raw.sourceDuration, 0.05));
  const startBeat = Math.max(0, finite(raw.startBeat, 0));
  const defaultLength = (sourceDuration * sourceBpm) / 60;
  const lengthBeats = Math.max(0.05, finite(raw.lengthBeats, defaultLength));
  const offsetSeconds = clamp(finite(raw.offsetSeconds, 0), 0, Math.max(0, sourceDuration - 0.05));

  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name ? raw.name : '音频片段',
    assetId: raw.assetId,
    startBeat,
    lengthBeats,
    offsetSeconds,
    sourceDuration,
    sourceBpm,
    gainDb: clamp(finite(raw.gainDb, 0), -60, 12),
    fadeIn: Math.max(0, finite(raw.fadeIn, 0)),
    fadeOut: Math.max(0, finite(raw.fadeOut, 0)),
  };
}

export function sanitizeAudioTrack(
  raw: Partial<AudioTrack> | null | undefined,
  fallbackBpm: number,
): AudioTrack | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const clips = Array.isArray(raw.clips)
    ? raw.clips
        .map((clip) => sanitizeAudioClip(clip, fallbackBpm))
        .filter((clip): clip is AudioClip => clip !== null)
    : [];
  return {
    id: raw.id,
    kind: 'audio',
    name: typeof raw.name === 'string' && raw.name ? raw.name : '音频轨',
    color: typeof raw.color === 'string' && raw.color ? raw.color : '#9ca3af',
    volume: clamp(finite(raw.volume, 1), 0, 1.3),
    pan: clamp(finite(raw.pan, 0), -1, 1),
    muted: Boolean(raw.muted),
    solo: Boolean(raw.solo),
    clips,
  };
}

export function cloneAudioTracks(tracks: AudioTrack[]): AudioTrack[] {
  return tracks.map((track) => ({
    ...track,
    clips: track.clips.map((clip) => ({ ...clip })),
  }));
}

export function createAudioTrack(name: string, options: Partial<AudioTrack> = {}): AudioTrack {
  return {
    id: uid('atrk'),
    kind: 'audio',
    name: name || '音频轨',
    color: '#9ca3af',
    volume: 1,
    pan: 0,
    muted: false,
    solo: false,
    clips: [],
    ...options,
    kind: 'audio',
  };
}

export function createAudioClip(input: {
  name: string;
  assetId: string;
  duration: number;
  bpm: number;
  startBeat?: number;
}): AudioClip {
  const lengthBeats = (Math.max(0.05, input.duration) * input.bpm) / 60;
  return {
    id: uid('aclip'),
    name: input.name || '音频片段',
    assetId: input.assetId,
    startBeat: input.startBeat ?? 0,
    lengthBeats,
    offsetSeconds: 0,
    sourceDuration: Math.max(0.05, input.duration),
    sourceBpm: input.bpm,
    gainDb: 0,
    fadeIn: 0,
    fadeOut: 0,
  };
}

export function findAudioClip(
  project: Project,
  clipId: string,
): { track: AudioTrack; clip: AudioClip } | null {
  for (const track of project.audioTracks ?? []) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

export function addAudioTrack(project: Project, track: AudioTrack): Project {
  return touch(project, { audioTracks: [...(project.audioTracks ?? []), track] });
}

export function updateAudioTrack(
  project: Project,
  trackId: string,
  patch: Partial<AudioTrack>,
): Project {
  return touch(project, {
    audioTracks: (project.audioTracks ?? []).map((track) =>
      track.id === trackId ? { ...track, ...patch } : track,
    ),
  });
}

export function updateAudioClip(
  project: Project,
  clipId: string,
  patch: Partial<AudioClip>,
): Project {
  return touch(project, {
    audioTracks: (project.audioTracks ?? []).map((track) => ({
      ...track,
      clips: track.clips.map((clip) => (clip.id === clipId ? { ...clip, ...patch } : clip)),
    })),
  });
}

export function removeAudioTrack(project: Project, trackId: string): Project {
  return touch(project, {
    audioTracks: (project.audioTracks ?? []).filter((track) => track.id !== trackId),
  });
}

export function removeAudioClip(project: Project, clipId: string): Project {
  return touch(project, {
    audioTracks: (project.audioTracks ?? []).map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => clip.id !== clipId),
    })),
  });
}
```

- [ ] **Step 5: 更新 `src/lib/project.ts`**

Import additions:

```ts
import {
  beatsPerBar,
  INSTRUMENTS,
  type AudioTrack,
  type Clip,
  type ChordEvent,
  type InstrumentId,
  type KeyMode,
  type Note,
  type Project,
  type Track,
} from '../types';
import { uid } from './util';
import { cloneAudioTracks, sanitizeAudioTrack } from './audio-project';
```

`emptyProject`：`version: 1` 改为 `version: 2`，并在 `tracks: []` 后加 `audioTracks: []`。

`cloneProject`：在 `tracks` 后加：

```ts
    audioTracks: cloneAudioTracks(project.audioTracks ?? []),
```

`ensureProjectShape` 的返回对象改为：

```ts
  const audioTracks = (project.audioTracks ?? [])
    .map((track) => sanitizeAudioTrack(track, project.bpm))
    .filter((track): track is AudioTrack => track !== null);

  return {
    ...project,
    version: 2,
    bars,
    tracks,
    chords,
    audioTracks,
    updatedAt: typeof project.updatedAt === 'number' ? project.updatedAt : Date.now(),
  };
```

- [ ] **Step 6: 更新持久化与作品库**

`src/state/persistence.ts`:

1. `looksLikeProject` 的 `project.version === 1` 改为：

```ts
    (project.version === 1 || project.version === 2) &&
```

2. `loadProject` 的 `const project: Project = { ... }` 中加入：

```ts
      version: 2,
      audioTracks: Array.isArray(parsed.audioTracks) ? parsed.audioTracks : [],
```

3. `importProjectFile` 的 `ensureProjectShape({...})` 会补 `audioTracks`，不需要额外改动；确认 `parsed` 展开时保留 `audioTracks`。

`src/state/library.ts`:

1. `projectLooksValid` 的 `project.version === 1` 改为：

```ts
    (project.version === 1 || project.version === 2) &&
```

2. `normalizeLibrary` 使用 `ensureProjectShape`，无需额外改动。

`src/ai/apply.ts` 的 `projectFromArrangement`：`version: 1` 改为 `version: 2`，并在 `tracks: []` 后加：

```ts
    audioTracks: [],
```

- [ ] **Step 7: 运行测试与类型检查**

Run: `npx vitest run tests/audio-model.test.ts`
Expected: PASS（5 tests）。

Run: `npm run typecheck`
Expected: PASS。若报 `Project` 字面量缺少 `audioTracks`，修对应字面量（应只有 `lib/project.ts` 与 `ai/apply.ts`）。

- [ ] **Step 8: 提交**

```bash
git add src/types.ts src/lib/audio-project.ts src/lib/project.ts src/state/persistence.ts src/state/library.ts src/ai/apply.ts tests/audio-model.test.ts
git commit -m "feat: add audio track model and project v2 migration"
```

---

### Task 2: 资产路径校验与服务端上传/下载

**Files:**
- Create: `server/asset-path.mjs`
- Create: `server/asset-path.d.ts`
- Modify: `server/index.mjs`
- Test: `tests/asset-path.test.ts`

**Interfaces:**
- Consumes: none.
- Produces: `resolveAssetPath(root: string, assetId: string): string | null`；`POST /api/assets/import?filename=...`；`GET|HEAD /api/assets/:assetId`。

- [ ] **Step 1: 写失败测试**

Create `tests/asset-path.test.ts`:

```ts
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAssetPath } from '../server/asset-path.mjs';

const root = path.resolve('/tmp/musiccooker-test');

describe('resolveAssetPath', () => {
  it('accepts nested relative ids', () => {
    expect(resolveAssetPath(root, 'imports/a/vocals.wav')).toBe(
      path.join(root, 'imports/a/vocals.wav'),
    );
  });

  it('rejects traversal and absolute paths', () => {
    expect(resolveAssetPath(root, '../secret.wav')).toBeNull();
    expect(resolveAssetPath(root, 'a/../../b.wav')).toBeNull();
    expect(resolveAssetPath(root, '/etc/passwd')).toBeNull();
  });

  it('rejects empty segments and empty ids', () => {
    expect(resolveAssetPath(root, '')).toBeNull();
    expect(resolveAssetPath(root, 'a//b.wav')).toBeNull();
    expect(resolveAssetPath(root, 'a/./b.wav')).toBeNull();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/asset-path.test.ts`
Expected: FAIL（找不到 `server/asset-path.mjs`）。

- [ ] **Step 3: 创建 `server/asset-path.mjs`**

```js
import path from 'node:path';

/**
 * Resolve an asset id under root, rejecting absolute paths, traversal,
 * empty segments and anything outside root.
 * @param {string} root
 * @param {string} assetId
 * @returns {string | null}
 */
export function resolveAssetPath(root, assetId) {
  if (typeof assetId !== 'string' || !assetId.trim()) return null;
  const normalized = assetId.split(String.fromCharCode(92)).join('/');
  if (normalized.startsWith('/') || normalized.includes('\0')) return null;
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return null;
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, normalized);
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) return null;
  return resolved;
}
```

Create `server/asset-path.d.ts`:

```ts
export function resolveAssetPath(root: string, assetId: string): string | null;
```

- [ ] **Step 4: 更新 `server/index.mjs`**

替换顶部 import：

```js
import http from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAssetPath } from './asset-path.mjs';
```

在 `const dist = ...` 后加入：

```js
const dataDir = path.resolve(root, process.env.MUSICCOOKER_DATA_DIR || 'data/generated');
const MAX_AUDIO_BYTES = 200 * 1024 * 1024;
```

在 `MIME` 对象中加入：

```js
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
```

在 `serveStatic` 前加入：

```js
async function readRawBody(req, maxBytes) {
  return await new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('文件过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function handleAssetImport(req, res, url) {
  const rawName = url.searchParams.get('filename') || 'audio.wav';
  const fileName =
    path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'audio.wav';
  const ext = path.extname(fileName).toLowerCase();
  if (!['.wav', '.mp3', '.flac', '.ogg', '.m4a'].includes(ext)) {
    json(res, 400, { error: '不支持的音频格式' });
    return;
  }
  let body;
  try {
    body = await readRawBody(req, MAX_AUDIO_BYTES);
  } catch (error) {
    json(res, 413, { error: error.message });
    return;
  }
  if (body.length === 0) {
    json(res, 400, { error: '空文件' });
    return;
  }
  const assetId = `imports/${randomUUID()}/${fileName}`;
  const target = resolveAssetPath(dataDir, assetId);
  if (!target) {
    json(res, 400, { error: '非法文件名' });
    return;
  }
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, body);
  json(res, 200, { assetId, bytes: body.length });
}

async function handleAssetGet(req, res, assetId) {
  const filePath = resolveAssetPath(dataDir, assetId);
  if (!filePath) {
    json(res, 403, { error: 'forbidden' });
    return;
  }
  let info;
  try {
    info = await stat(filePath);
  } catch {
    json(res, 404, { error: 'not found' });
    return;
  }
  if (!info.isFile()) {
    json(res, 404, { error: 'not found' });
    return;
  }
  const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=([0-9]*)-([0-9]*)$/.exec(range);
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
    if (start > end || start >= info.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Type': type,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${info.size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': info.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}
```

在 `http.createServer` 的路由里，`/api/config` 之后、`/api/llm` 之前加入：

```js
  if (url.pathname === '/api/assets/import') {
    if (req.method !== 'POST') {
      json(res, 405, { error: '只支持 POST' });
      return;
    }
    await handleAssetImport(req, res, url);
    return;
  }
  if (url.pathname.startsWith('/api/assets/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      json(res, 405, { error: '不支持的方法' });
      return;
    }
    const assetId = decodeURIComponent(url.pathname.slice('/api/assets/'.length));
    await handleAssetGet(req, res, assetId);
    return;
  }
```

- [ ] **Step 5: 运行单测与手动验证**

Run: `npx vitest run tests/asset-path.test.ts`
Expected: PASS（3 tests）。

手动：

```bash
npm run dev
# 另一个终端
printf 'RIFF0000WAVE' > /tmp/test.wav
curl -s -X POST --data-binary @/tmp/test.wav \
  'http://127.0.0.1:8788/api/assets/import?filename=test.wav'
# 期望：{"assetId":"imports/<uuid>/test.wav","bytes":12}
curl -s -o /dev/null -w '%{http_code} %{size_download}\n' \
  'http://127.0.0.1:8788/api/assets/imports/<uuid>/test.wav'
# 期望：200 12
curl -s -o /dev/null -w '%{http_code} %{size_download}\n' -H 'Range: bytes=0-3' \
  'http://127.0.0.1:8788/api/assets/imports/<uuid>/test.wav'
# 期望：206 4
curl -s -o /dev/null -w '%{http_code}\n' \
  'http://127.0.0.1:8788/api/assets/../../etc/passwd'
# 期望：403
```

- [ ] **Step 6: 提交**

```bash
git add server/asset-path.mjs server/asset-path.d.ts server/index.mjs tests/asset-path.test.ts
git commit -m "feat: add audio asset upload and range download"
```---

### Task 3: 选中/删除同时支持音频轨

**Files:**
- Modify: `src/lib/edits.ts`
- Modify: `src/state/store.ts`
- Modify: `src/App.tsx`
- Test: `tests/audio-edits.test.ts`

**Interfaces:**
- Consumes: `findAudioClip`、`removeAudioClip`（Task 1）。
- Produces: `locateAnyClip(project, clipId): LocatedClip | null`、`removeAnyClip(project, clipId): Project`、`store.openAudioClip(trackId, clipId)`、`store.closeAudioInspector()`、`UiState.audioInspectorClipId`。

- [ ] **Step 1: 写失败测试**

Create `tests/audio-edits.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { emptyProject } from '../src/lib/project';
import { createAudioClip, createAudioTrack, updateAudioClip } from '../src/lib/audio-project';
import { locateAnyClip, removeAnyClip } from '../src/lib/edits';

function makeProject() {
  const project = emptyProject({ bars: 8 });
  const track = createAudioTrack('vocals');
  const clip = createAudioClip({
    name: 'vocals',
    assetId: 'imports/x/vocals.wav',
    duration: 10,
    bpm: 120,
  });
  track.clips.push(clip);
  project.audioTracks.push(track);
  return { project, track, clip };
}

describe('audio selection and deletion', () => {
  it('locates audio clips', () => {
    const { project, track, clip } = makeProject();
    const located = locateAnyClip(project, clip.id);
    expect(located?.kind).toBe('audio');
    expect(located?.track.id).toBe(track.id);
  });

  it('updates audio clip fields', () => {
    const { project, clip } = makeProject();
    const next = updateAudioClip(project, clip.id, { gainDb: -3, fadeIn: 0.5 });
    const located = locateAnyClip(next, clip.id);
    expect(located?.kind).toBe('audio');
    if (located?.kind === 'audio') {
      expect(located.clip.gainDb).toBe(-3);
      expect(located.clip.fadeIn).toBe(0.5);
    }
  });

  it('removes audio clips without touching MIDI clips', () => {
    const { project, clip } = makeProject();
    const next = removeAnyClip(project, clip.id);
    expect(locateAnyClip(next, clip.id)).toBeNull();
    expect(next.audioTracks[0].clips).toHaveLength(0);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/audio-edits.test.ts`
Expected: FAIL（`locateAnyClip`/`removeAnyClip` 不存在）。

- [ ] **Step 3: 更新 `src/lib/edits.ts`**

Import 改为：

```ts
import type { AudioClip, AudioTrack, Clip, Note, Project, Track } from '../types';
import { beatsPerBar } from '../types';
import { findAudioClip, removeAudioClip } from './audio-project';
```

在文件末尾加入：

```ts
export type LocatedClip =
  | { kind: 'midi'; track: Track; clip: Clip }
  | { kind: 'audio'; track: AudioTrack; clip: AudioClip };

export function locateAnyClip(project: Project, clipId: string | null): LocatedClip | null {
  if (!clipId) return null;
  for (const track of project.tracks) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { kind: 'midi', track, clip };
  }
  const audio = findAudioClip(project, clipId);
  return audio ? { kind: 'audio', track: audio.track, clip: audio.clip } : null;
}

export function removeAnyClip(project: Project, clipId: string): Project {
  const located = locateAnyClip(project, clipId);
  if (!located) return project;
  return located.kind === 'audio' ? removeAudioClip(project, clipId) : removeClip(project, clipId);
}
```

- [ ] **Step 4: 更新 `src/state/store.ts`**

1. 把 `locateClip` import 改为：

```ts
import { locateAnyClip } from '../lib/edits';
```

2. `UiState` 在 `selectedClipId` 后加入：

```ts
  audioInspectorClipId: string | null;
```

3. `initialUi` 在 `selectedClipId` 后加入：

```ts
    audioInspectorClipId: null,
```

4. 整个 `normalizeUi` 替换为：

```ts
  private normalizeUi(ui: UiState, project: Project): UiState {
    let { selectedTrackId, selectedClipId, showPianoRoll, audioInspectorClipId } = ui;
    const located = selectedClipId ? locateAnyClip(project, selectedClipId) : null;
    if (selectedClipId && !located) selectedClipId = null;

    const allTracks = [...project.tracks, ...(project.audioTracks ?? [])];
    if (!selectedTrackId || !allTracks.some((track) => track.id === selectedTrackId)) {
      selectedTrackId = located?.track.id ?? allTracks[0]?.id ?? null;
    }
    if (!located || located.kind !== 'midi') showPianoRoll = false;

    if (audioInspectorClipId) {
      const inspected = locateAnyClip(project, audioInspectorClipId);
      if (!inspected || inspected.kind !== 'audio') audioInspectorClipId = null;
    }

    return { ...ui, selectedTrackId, selectedClipId, showPianoRoll, audioInspectorClipId };
  }
```

5. 在 `openClip` 后加入：

```ts
  openAudioClip(trackId: string, clipId: string): void {
    this.setUi({
      selectedTrackId: trackId,
      selectedClipId: clipId,
      showPianoRoll: false,
      audioInspectorClipId: clipId,
    });
  }

  closeAudioInspector(): void {
    this.setUi({ audioInspectorClipId: null });
  }
```

- [ ] **Step 5: 更新 `src/App.tsx` 删除逻辑**

把 import：

```ts
import { locateClip, removeClip } from './lib/edits';
```

改为：

```ts
import { locateAnyClip, removeAnyClip } from './lib/edits';
```

把 Delete/Backspace 分支里的 `locateClip`/`removeClip` 改为：

```ts
        const located = locateAnyClip(store.state.project, clipId);
        if (!located) return;
        event.preventDefault();
        store.setProject(removeAnyClip(store.state.project, clipId), {
          history: true,
          ui: { selectedClipId: null, showPianoRoll: false, audioInspectorClipId: null },
        });
```

在 Escape 分支里，`showPianoRoll` 之前加入：

```ts
        if (store.state.ui.audioInspectorClipId) {
          store.closeAudioInspector();
          return;
        }
```

- [ ] **Step 6: 运行测试与类型检查**

Run: `npx vitest run tests/audio-edits.test.ts`
Expected: PASS（3 tests）。

Run: `npm run typecheck`
Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add src/lib/edits.ts src/state/store.ts src/App.tsx tests/audio-edits.test.ts
git commit -m "feat: select and delete audio clips alongside midi clips"
```

---

### Task 4: 调度纯函数、资产加载与波形峰值

**Files:**
- Create: `src/audio/audio-schedule.ts`
- Create: `src/audio/assets.ts`
- Create: `src/components/useAudioPeaks.ts`
- Test: `tests/audio-schedule.test.ts`

**Interfaces:**
- Consumes: `AudioClip`、`Project`。
- Produces: `AudioClipPlan`、`planAudioClip(clip, projectBpm, startBeat)`、`adjustAudioPlan(plan, lateSeconds)`、`connectAudioPlan(ctx, destination, buffer, plan, startAt)`、`audioSignature(project)`、`assetUrl(assetId)`、`fetchAssetArrayBuffer(assetId)`、`decodeAsset(ctx, assetId)`、`computePeaks(buffer, bucketCount)`、`useAudioPeaks(assetId, buckets)`。

- [ ] **Step 1: 写失败测试**

Create `tests/audio-schedule.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { adjustAudioPlan, audioSignature, planAudioClip } from '../src/audio/audio-schedule';
import { computePeaks } from '../src/audio/assets';
import { emptyProject } from '../src/lib/project';
import type { AudioClip } from '../src/types';

function clip(overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    id: 'c1',
    name: 'vocals',
    assetId: 'imports/x/vocals.wav',
    startBeat: 0,
    lengthBeats: 8,
    offsetSeconds: 0,
    sourceDuration: 10,
    sourceBpm: 120,
    gainDb: 0,
    fadeIn: 0,
    fadeOut: 0,
    ...overrides,
  };
}

describe('audio clip scheduling', () => {
  it('keeps original speed when project and source bpm match', () => {
    const plan = planAudioClip(clip(), 120, 0);
    expect(plan?.playbackRate).toBe(1);
    expect(plan?.when).toBe(0);
    expect(plan?.offset).toBe(0);
    expect(plan?.duration).toBe(4);
    expect(plan?.outputSeconds).toBe(4);
  });

  it('speeds up when project bpm is higher than source bpm', () => {
    const plan = planAudioClip(clip({ lengthBeats: 4, sourceBpm: 60 }), 120, 0);
    expect(plan?.playbackRate).toBe(2);
    expect(plan?.duration).toBe(4);
    expect(plan?.outputSeconds).toBe(2);
  });

  it('advances the source offset when starting mid-clip', () => {
    const plan = planAudioClip(clip(), 120, 2);
    expect(plan?.when).toBe(0);
    expect(plan?.offset).toBe(1);
    expect(plan?.duration).toBe(3);
    expect(plan?.outputSeconds).toBe(3);
  });

  it('clamps fades to the remaining output', () => {
    const plan = planAudioClip(clip({ fadeIn: 2, fadeOut: 2 }), 120, 3);
    expect(plan?.fadeIn).toBe(2);
    expect(plan?.fadeOut).toBe(0.5);
  });

  it('adjusts a plan when the buffer loads late', () => {
    const base = planAudioClip(clip(), 120, 0)!;
    const adjusted = adjustAudioPlan(base, 1);
    expect(adjusted?.offset).toBe(1);
    expect(adjusted?.duration).toBe(3);
    expect(adjusted?.outputSeconds).toBe(3);
    expect(adjustAudioPlan(base, 9)).toBeNull();
  });

  it('changes the audio signature when gain changes', () => {
    const project = emptyProject({ bars: 4 });
    const a = audioSignature(project);
    project.audioTracks.push({
      id: 'a1',
      kind: 'audio',
      name: 'vocals',
      color: '#fff',
      volume: 1,
      pan: 0,
      muted: false,
      solo: false,
      clips: [clip()],
    });
    const b = audioSignature(project);
    expect(b).not.toBe(a);
    project.audioTracks[0].clips[0].gainDb = -3;
    expect(audioSignature(project)).not.toBe(b);
  });

  it('computes waveform peaks', () => {
    const buffer = {
      getChannelData: () => new Float32Array([0, 1, -1, 0.5]),
    } as unknown as AudioBuffer;
    expect(Array.from(computePeaks(buffer, 2))).toEqual([1, 1]);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/audio-schedule.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 创建 `src/audio/audio-schedule.ts`**

```ts
import type { AudioClip, Project } from '../types';

export interface AudioClipPlan {
  clip: AudioClip;
  /** 相对 session 起点的秒数。 */
  when: number;
  /** 源音频裁剪起点（秒）。 */
  offset: number;
  /** 播放的源音频时长（秒）。 */
  duration: number;
  playbackRate: number;
  /** 本次播放的输出时长（秒）。 */
  outputSeconds: number;
  fadeIn: number;
  fadeOut: number;
  gain: number;
}

export function planAudioClip(
  clip: AudioClip,
  projectBpm: number,
  startBeat: number,
): AudioClipPlan | null {
  const playbackRate = projectBpm / clip.sourceBpm;
  if (!Number.isFinite(playbackRate) || playbackRate <= 0) return null;

  const outputSeconds = (clip.lengthBeats * 60) / projectBpm;
  const sourceSeconds = Math.min(
    (clip.lengthBeats * 60) / clip.sourceBpm,
    clip.sourceDuration - clip.offsetSeconds,
  );
  if (outputSeconds <= 0 || sourceSeconds <= 0) return null;

  const elapsedBeats = Math.max(0, startBeat - clip.startBeat);
  const elapsedOutput = Math.min(outputSeconds, (elapsedBeats * 60) / projectBpm);
  const elapsedSource = elapsedOutput * playbackRate;
  const remainingSource = sourceSeconds - elapsedSource;
  if (remainingSource <= 0.01) return null;

  const when = Math.max(0, ((clip.startBeat - startBeat) * 60) / projectBpm);
  const outputRemaining = outputSeconds - elapsedOutput;
  const fadeIn = Math.max(0, Math.min(clip.fadeIn, outputRemaining));
  const fadeOut = Math.max(0, Math.min(clip.fadeOut, outputRemaining - fadeIn));

  return {
    clip,
    when,
    offset: clip.offsetSeconds + elapsedSource,
    duration: remainingSource,
    playbackRate,
    outputSeconds: outputRemaining,
    fadeIn,
    fadeOut,
    gain: 10 ** (clip.gainDb / 20),
  };
}

export function adjustAudioPlan(plan: AudioClipPlan, lateSeconds: number): AudioClipPlan | null {
  if (lateSeconds <= 0) return plan;
  if (lateSeconds >= plan.outputSeconds) return null;
  const lateSource = lateSeconds * plan.playbackRate;
  const duration = plan.duration - lateSource;
  if (duration <= 0.01) return null;
  const outputSeconds = plan.outputSeconds - lateSeconds;
  return {
    ...plan,
    when: 0,
    offset: plan.offset + lateSource,
    duration,
    outputSeconds,
    fadeIn: Math.max(0, plan.fadeIn - lateSeconds),
    fadeOut: Math.min(plan.fadeOut, outputSeconds),
  };
}

export function connectAudioPlan(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  plan: AudioClipPlan,
  startAt: number,
): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = plan.playbackRate;

  const gain = ctx.createGain();
  const output = plan.outputSeconds;
  const fadeIn = Math.min(plan.fadeIn, output);
  const fadeOut = Math.min(plan.fadeOut, output - fadeIn);

  gain.gain.setValueAtTime(fadeIn > 0 ? 0 : plan.gain, startAt);
  if (fadeIn > 0) gain.gain.linearRampToValueAtTime(plan.gain, startAt + fadeIn);
  if (fadeOut > 0) {
    gain.gain.setValueAtTime(plan.gain, startAt + output - fadeOut);
    gain.gain.linearRampToValueAtTime(0, startAt + output);
  }

  source.connect(gain).connect(destination);
  source.start(startAt, plan.offset, plan.duration);
  source.stop(startAt + output);
  return source;
}

export function audioSignature(project: Project): string {
  return (project.audioTracks ?? [])
    .map((track) => {
      const clips = track.clips
        .map((clip) =>
          [
            clip.assetId,
            clip.startBeat,
            clip.lengthBeats,
            clip.offsetSeconds,
            clip.sourceBpm,
            clip.gainDb,
            clip.fadeIn,
            clip.fadeOut,
          ].join(':'),
        )
        .join(',');
      return `${track.id}=${clips}`;
    })
    .join('|');
}
```

- [ ] **Step 4: 创建 `src/audio/assets.ts`**

```ts
const bufferCache = new Map<string, Promise<ArrayBuffer>>();
let sharedCtx: AudioContext | null = null;

export function assetUrl(assetId: string): string {
  return `/api/assets/${assetId.split('/').map(encodeURIComponent).join('/')}`;
}

export function getSharedAudioContext(): AudioContext {
  if (!sharedCtx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

export async function fetchAssetArrayBuffer(assetId: string): Promise<ArrayBuffer> {
  const cached = bufferCache.get(assetId);
  if (cached) return cached;
  const promise = fetch(assetUrl(assetId)).then(async (response) => {
    if (!response.ok) throw new Error(`音频加载失败：${response.status}`);
    return response.arrayBuffer();
  });
  bufferCache.set(assetId, promise);
  promise.catch(() => bufferCache.delete(assetId));
  return promise;
}

export async function decodeAsset(ctx: BaseAudioContext, assetId: string): Promise<AudioBuffer> {
  const data = await fetchAssetArrayBuffer(assetId);
  return ctx.decodeAudioData(data.slice(0));
}

export function computePeaks(buffer: AudioBuffer, bucketCount = 600): Float32Array {
  const peaks = new Float32Array(bucketCount);
  const channel = buffer.getChannelData(0);
  if (channel.length === 0) return peaks;
  const step = Math.max(1, Math.floor(channel.length / bucketCount));
  for (let index = 0; index < bucketCount; index += 1) {
    let max = 0;
    const start = index * step;
    const end = Math.min(channel.length, start + step);
    for (let cursor = start; cursor < end; cursor += 1) {
      max = Math.max(max, Math.abs(channel[cursor]));
    }
    peaks[index] = max;
  }
  return peaks;
}
```

- [ ] **Step 5: 创建 `src/components/useAudioPeaks.ts`**

```ts
import { useEffect, useState } from 'react';
import { computePeaks, decodeAsset, getSharedAudioContext } from '../audio/assets';

const cache = new Map<string, Float32Array>();

export function useAudioPeaks(assetId: string, buckets = 600): Float32Array | null {
  const [peaks, setPeaks] = useState<Float32Array | null>(() => cache.get(assetId) ?? null);

  useEffect(() => {
    let cancelled = false;
    const cached = cache.get(assetId);
    if (cached) {
      setPeaks(cached);
      return;
    }
    setPeaks(null);
    void decodeAsset(getSharedAudioContext(), assetId)
      .then((buffer) => {
        const next = computePeaks(buffer, buckets);
        cache.set(assetId, next);
        if (!cancelled) setPeaks(next);
      })
      .catch(() => {
        if (!cancelled) setPeaks(null);
      });
    return () => {
      cancelled = true;
    };
  }, [assetId, buckets]);

  return peaks;
}
```

- [ ] **Step 6: 运行测试**

Run: `npx vitest run tests/audio-schedule.test.ts`
Expected: PASS（7 tests）。

Run: `npm run typecheck`
Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add src/audio/audio-schedule.ts src/audio/assets.ts src/components/useAudioPeaks.ts tests/audio-schedule.test.ts
git commit -m "feat: add audio scheduling, asset loading, and waveform peaks"
```

---

### Task 5: 播放引擎接入音频轨

**Files:**
- Modify: `src/audio/graph.ts`
- Modify: `src/audio/engine.ts`

**Interfaces:**
- Consumes: `planAudioClip`、`adjustAudioPlan`、`connectAudioPlan`、`audioSignature`、`decodeAsset`、`totalBeats`。
- Produces: `PlaybackEngine` 在播放/暂停/循环/seek 时正确调度音频片段。

- [ ] **Step 1: 让轨道总线接受音频轨**

`src/audio/graph.ts` 顶部加入：

```ts
export interface TrackLike {
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
}
```

把 `trackAudible` 和 `updateTrackBus` 的 `track: Track` 参数改为 `track: TrackLike`：

```ts
export function trackAudible(track: TrackLike, anySolo: boolean): boolean {
  return !track.muted && (!anySolo || track.solo);
}

export function updateTrackBus(bus: TrackBus, track: TrackLike, anySolo: boolean): void {
  const audible = trackAudible(track, anySolo);
  const target = audible ? Math.max(0, Math.min(1.3, track.volume)) : 0;
  bus.volume.gain.setTargetAtTime(target, 0, 0.01);
  bus.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, track.pan)), 0, 0.01);
}
```

- [ ] **Step 2: 修改 `src/audio/engine.ts`**

Import additions：

```ts
import { totalBeats } from '../types';
import { adjustAudioPlan, audioSignature, connectAudioPlan, planAudioClip } from './audio-schedule';
import { decodeAsset } from './assets';
```

在 `PlaybackEngine` 字段区加入：

```ts
  private audioSources: AudioBufferSourceNode[] = [];
  private audioSignatureValue = '';
```

把 `setProject` 替换为：

```ts
  setProject(project: Project): void {
    const previousNote = this.noteSignature;
    const previousAudio = this.audioSignatureValue;
    this.project = project;
    this.bps = project.bpm / 60;
    this.notes = flattenNotes(project);
    this.noteSignature = this.noteSignatureOf(project);
    this.audioSignatureValue = audioSignature(project);

    if (!this.playing) {
      if (this.session) this.updateBusParams();
      return;
    }
    if (this.noteSignature !== previousNote || this.audioSignatureValue !== previousAudio) {
      this.restartAt(this.getPosition());
    } else {
      this.updateBusParams();
    }
  }
```

把 `updateBusParams` 替换为：

```ts
  private updateBusParams(): void {
    if (!this.project) return;
    const allTracks = [...this.project.tracks, ...(this.project.audioTracks ?? [])];
    const anySolo = allTracks.some((track) => track.solo);
    for (const track of allTracks) {
      const bus = this.buses.get(track.id);
      if (bus) updateTrackBus(bus, track, anySolo);
    }
  }
```

在 `destroySession` 开头加入：

```ts
    for (const source of this.audioSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        /* 已停止 */
      }
    }
    this.audioSources = [];
```

在 `buildSession` 的 MIDI 循环后加入：

```ts
    for (const track of this.project.audioTracks ?? []) {
      this.buses.set(
        track.id,
        createTrackBus(this.ctx, session, {
          volume: track.volume,
          pan: track.pan,
          reverb: 0,
        }),
      );
    }
```

把 `start` 里的：

```ts
    const end = projectBeats(project);
```

改为：

```ts
    const end = totalBeats(project);
```

并在 `this.tick();` 后加入：

```ts
    this.scheduleAudio(startAt);
```

把 `seek` 和 `tick` 里的 `projectBeats(this.project)` 都改为 `totalBeats(this.project)`。

在 `tick` 后加入新方法：

```ts
  private scheduleAudio(startBeat: number): void {
    if (!this.ctx || !this.project) return;
    const ctx = this.ctx;
    const session = this.session;
    const startedAt = this.startedAt;
    const bpm = this.project.bpm;

    for (const track of this.project.audioTracks ?? []) {
      const bus = this.buses.get(track.id);
      if (!bus) continue;
      for (const clip of track.clips) {
        const base = planAudioClip(clip, bpm, startBeat);
        if (!base) continue;
        void decodeAsset(ctx, clip.assetId)
          .then((buffer) => {
            if (!this.playing || this.session !== session || this.ctx !== ctx) return;
            const target = startedAt + base.when;
            const now = ctx.currentTime + 0.02;
            const startAt = Math.max(target, now);
            const plan = adjustAudioPlan(base, startAt - target);
            if (!plan) return;
            const source = connectAudioPlan(ctx, bus.input, buffer, plan, startAt);
            this.audioSources.push(source);
            source.onended = () => {
              this.audioSources = this.audioSources.filter((item) => item !== source);
              try {
                source.disconnect();
              } catch {
                /* 已断开 */
              }
            };
          })
          .catch(() => {
            /* 资产缺失：静音跳过 */
          });
      }
    }
  }
```

- [ ] **Step 3: 运行类型检查与现有测试**

Run: `npm run typecheck`
Expected: PASS。

Run: `npm test`
Expected: PASS（现有测试 + Task 1/3/4 新测试）。

- [ ] **Step 4: 手动验证**

1. `npm run dev`，打开 http://localhost:5173。
2. 通过 TopBar 导入一个 WAV（Task 8 完成后可点；若 UI 未接，可先在浏览器 console 用 `__musiccooker.store` 注入音频轨）。
3. 按空格播放，确认音频与已有 MIDI 一起发声；暂停/继续/循环/seek 不叠加、不爆音。
4. 调音量、静音、独奏，确认音频轨响应。

- [ ] **Step 5: 提交**

```bash
git add src/audio/graph.ts src/audio/engine.ts
git commit -m "feat: schedule audio clips in playback engine"
```---

### Task 6: 离线导出混入音频轨

**Files:**
- Modify: `src/audio/export.ts`
- Test: `tests/audio-export.test.ts`

**Interfaces:**
- Consumes: `planAudioClip`、`connectAudioPlan`、`decodeAsset`、`totalBeats`。
- Produces: `exportSampleRate(project): number`；`renderProjectToBuffer` 输出同时包含 MIDI 与音频。

- [ ] **Step 1: 写失败测试**

Create `tests/audio-export.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { exportSampleRate } from '../src/audio/export';
import { createAudioClip, createAudioTrack } from '../src/lib/audio-project';
import { emptyProject } from '../src/lib/project';

describe('export sample rate', () => {
  it('uses 44.1kHz without audio tracks', () => {
    expect(exportSampleRate(emptyProject())).toBe(44100);
  });

  it('uses 48kHz when an audio clip exists', () => {
    const project = emptyProject();
    const track = createAudioTrack('vocals');
    track.clips.push(
      createAudioClip({ name: 'vocals', assetId: 'imports/x/v.wav', duration: 10, bpm: 120 }),
    );
    project.audioTracks.push(track);
    expect(exportSampleRate(project)).toBe(48000);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/audio-export.test.ts`
Expected: FAIL（`exportSampleRate` 不存在）。

- [ ] **Step 3: 修改 `src/audio/export.ts`**

Import 增加：

```ts
import { connectAudioPlan, planAudioClip } from './audio-schedule';
import { decodeAsset } from './assets';
```

在 `encodeWav` 后加入：

```ts
export function exportSampleRate(project: Project): number {
  return (project.audioTracks ?? []).some((track) => track.clips.length > 0) ? 48000 : 44100;
}
```

把整个 `renderProjectToBuffer` 替换为：

```ts
export async function renderProjectToBuffer(
  project: Project,
  sampleRate = exportSampleRate(project),
): Promise<AudioBuffer> {
  const bpb = beatsPerBar(project.timeSignature);
  const secondsPerBeat = 60 / project.bpm;
  const beats = Math.max(totalBeats(project), bpb * 1);
  const seconds = beats * secondsPerBeat + 4;
  const frames = Math.ceil(seconds * sampleRate);
  const offline = new OfflineAudioContext(2, frames, sampleRate);
  const masterChain = createMasterChain(offline, offline.destination);
  const session = createSession(offline, masterChain.master);
  const kit = createVoiceKit(offline);
  const allTracks = [...project.tracks, ...(project.audioTracks ?? [])];
  const anySolo = allTracks.some((track) => track.solo);
  const buses = new Map<string, ReturnType<typeof createTrackBus>>();

  for (const track of project.tracks) {
    const meta = INSTRUMENTS[track.instrument];
    const bus = createTrackBus(offline, session, {
      volume: trackAudible(track, anySolo) ? track.volume : 0,
      pan: track.pan,
      reverb: meta.reverb,
    });
    buses.set(track.id, bus);
  }

  for (const track of project.audioTracks ?? []) {
    const bus = createTrackBus(offline, session, {
      volume: trackAudible(track, anySolo) ? track.volume : 0,
      pan: track.pan,
      reverb: 0,
    });
    buses.set(track.id, bus);
  }

  for (const track of project.tracks) {
    const bus = buses.get(track.id);
    if (!bus) continue;
    for (const clip of track.clips) {
      for (const note of clip.notes) {
        const start = (clip.start + note.start) * secondsPerBeat;
        if (start < 0) continue;
        playVoice(
          kit,
          bus.input,
          track.instrument,
          note.pitch,
          start,
          Math.max(0.05, note.duration * secondsPerBeat),
          note.velocity,
        );
      }
    }
  }

  await Promise.all(
    (project.audioTracks ?? []).flatMap((track) =>
      track.clips.map(async (clip) => {
        const bus = buses.get(track.id);
        const plan = planAudioClip(clip, project.bpm, 0);
        if (!bus || !plan) return;
        const buffer = await decodeAsset(offline, clip.assetId);
        connectAudioPlan(offline, bus.input, buffer, plan, plan.when);
      }),
    ),
  );

  return offline.startRendering();
}
```

- [ ] **Step 4: 运行测试与类型检查**

Run: `npx vitest run tests/audio-export.test.ts`
Expected: PASS（2 tests）。

Run: `npm run typecheck`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/audio/export.ts tests/audio-export.test.ts
git commit -m "feat: mix audio clips into offline export"
```

---

### Task 7: 时间线渲染音频轨与波形

**Files:**
- Create: `src/components/AudioTrackHeader.tsx`
- Create: `src/components/AudioClipView.tsx`
- Modify: `src/components/Arrangement.tsx`
- Modify: `src/components/LibraryModal.tsx`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `AudioTrack`、`AudioClip`、`useAudioPeaks`、`updateAudioClip`、`updateAudioTrack`、`removeAudioTrack`。
- Produces: 时间线中可拖动/裁剪/选中的音频片段；音频轨头；作品库计数包含音频轨。

- [ ] **Step 1: 创建 `src/components/AudioTrackHeader.tsx`**

```tsx
import type { AudioTrack } from '../types';
import { store, useStore } from '../state/store';
import { removeAudioTrack, updateAudioTrack } from '../lib/audio-project';
import { withAlpha } from '../lib/color';
import { Trash, Volume } from './Icons';

export default function AudioTrackHeader({
  track,
  selected,
}: {
  track: AudioTrack;
  selected: boolean;
}) {
  useStore();

  const patch = (changes: Partial<AudioTrack>, history = true) => {
    store.setProject(updateAudioTrack(store.state.project, track.id, changes), { history });
  };

  return (
    <div
      className={`track-head audio-track-head ${selected ? 'is-selected' : ''}`}
      onClick={() => store.select(track.id, null, false)}
    >
      <div className="track-accent" style={{ background: track.color }} />
      <div className="track-head-body">
        <div className="track-row">
          <span
            className="track-badge"
            style={{ background: withAlpha(track.color, 0.16), color: track.color }}
          >
            WAV
          </span>
          <input
            className="track-name-input"
            value={track.name}
            spellCheck={false}
            aria-label="音频轨名称"
            onChange={(event) => patch({ name: event.target.value.slice(0, 24) }, false)}
            onBlur={() => {
              if (!track.name.trim()) patch({ name: '音频轨' }, true);
            }}
          />
          <button
            className={`chip-btn ${track.muted ? 'is-on' : ''}`}
            title={track.muted ? '取消静音' : '静音'}
            onClick={(event) => {
              event.stopPropagation();
              patch({ muted: !track.muted });
            }}
          >
            M
          </button>
          <button
            className={`chip-btn solo ${track.solo ? 'is-on' : ''}`}
            title={track.solo ? '取消独奏' : '独奏'}
            onClick={(event) => {
              event.stopPropagation();
              patch({ solo: !track.solo });
            }}
          >
            S
          </button>
        </div>
        <div className="track-row track-row-2">
          <span className="audio-kind">音频</span>
          <span className="vol-wrap" onClick={(event) => event.stopPropagation()}>
            <Volume size={13} />
            <input
              type="range"
              className="vol-slider"
              min={0}
              max={1.3}
              step={0.01}
              value={track.volume}
              aria-label={`${track.name} 音量`}
              onPointerDown={() => store.beginHistory()}
              onChange={(event) => patch({ volume: Number(event.target.value) }, false)}
              onPointerUp={() => store.endHistory()}
            />
          </span>
          <span className="pan-wrap" onClick={(event) => event.stopPropagation()}>
            <span className="pan-label">PAN</span>
            <input
              type="range"
              className="vol-slider"
              min={-1}
              max={1}
              step={0.01}
              value={track.pan}
              aria-label={`${track.name} 声像`}
              onPointerDown={() => store.beginHistory()}
              onChange={(event) => patch({ pan: Number(event.target.value) }, false)}
              onPointerUp={() => store.endHistory()}
            />
          </span>
          <button
            className="track-del"
            title="删除音频轨"
            onClick={(event) => {
              event.stopPropagation();
              store.setProject(removeAudioTrack(store.state.project, track.id), {
                history: true,
                ui: {
                  selectedTrackId: null,
                  selectedClipId: null,
                  audioInspectorClipId: null,
                  showPianoRoll: false,
                },
              });
              store.toast(`已删除「${track.name}」，可以撤销`, 'info');
            }}
          >
            <Trash size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: 创建 `src/components/AudioClipView.tsx`**

```tsx
import { useRef, useState } from 'react';
import type { AudioClip, AudioTrack } from '../types';
import { store, useStore } from '../state/store';
import { updateAudioClip } from '../lib/audio-project';
import { clamp, snapBeat } from '../lib/format';
import { withAlpha } from '../lib/color';
import { useAudioPeaks } from './useAudioPeaks';

interface Props {
  track: AudioTrack;
  clip: AudioClip;
  selected: boolean;
  zoom: number;
  maxBeats: number;
}

export default function AudioClipView({ track, clip, selected, zoom, maxBeats }: Props) {
  useStore();
  const peaks = useAudioPeaks(clip.assetId);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    origStart: number;
    origLength: number;
    mode: 'move' | 'resize';
    moved: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    store.select(track.id, clip.id, false);
    const rect = event.currentTarget.getBoundingClientRect();
    const mode = event.clientX > rect.right - 14 ? 'resize' : 'move';
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      origStart: clip.startBeat,
      origLength: clip.lengthBeats,
      mode,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const deltaX = event.clientX - drag.startX;
    if (!drag.moved) {
      if (Math.abs(deltaX) < 4) return;
      drag.moved = true;
      setDragging(true);
      store.beginHistory();
    }
    const delta = deltaX / zoom;
    const snap = event.altKey ? 0 : 0.25;
    if (drag.mode === 'move') {
      const startBeat = clamp(
        snapBeat(drag.origStart + delta, snap),
        0,
        Math.max(0, maxBeats - drag.origLength),
      );
      store.setProject(updateAudioClip(store.state.project, clip.id, { startBeat }), {
        history: false,
      });
    } else {
      const maxBySource = ((clip.sourceDuration - clip.offsetSeconds) * clip.sourceBpm) / 60;
      const lengthBeats = clamp(
        snapBeat(drag.origLength + delta, snap),
        0.25,
        Math.max(0.25, Math.min(maxBeats - drag.origStart, maxBySource)),
      );
      store.setProject(updateAudioClip(store.state.project, clip.id, { lengthBeats }), {
        history: false,
      });
    }
  };

  const onPointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (drag?.moved) store.endHistory();
  };

  const width = Math.max(18, clip.lengthBeats * zoom);
  const bars = peaks ?? new Float32Array(100);

  return (
    <div
      className={`clip audio-clip ${selected ? 'is-selected' : ''} ${dragging ? 'is-dragging' : ''}`}
      style={{
        left: clip.startBeat * zoom,
        width,
        background: `linear-gradient(180deg, ${withAlpha(track.color, 0.24)}, ${withAlpha(track.color, 0.09)})`,
        borderColor: withAlpha(track.color, selected ? 0.9 : 0.45),
      }}
      title={`${clip.name} · 双击调整增益/淡入淡出`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(event) => {
        event.stopPropagation();
        store.openAudioClip(track.id, clip.id);
      }}
    >
      <div className="clip-top" style={{ color: track.color }}>
        <span className="clip-name">{clip.name}</span>
        <span className="clip-notes-count">WAV</span>
      </div>
      <svg
        className="audio-waveform"
        viewBox={`0 0 ${bars.length} 24`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {Array.from(bars).map((value, index) => (
          <rect
            key={index}
            x={index}
            y={12 - value * 11}
            width={0.8}
            height={Math.max(0.5, value * 22)}
            fill={withAlpha(track.color, 0.85)}
          />
        ))}
      </svg>
      <span className="clip-resize" />
    </div>
  );
}
```

- [ ] **Step 3: 更新 `src/components/Arrangement.tsx`**

Import 增加：

```ts
  totalBeats,
```

并在组件 import 区加入：

```ts
import AudioTrackHeader from './AudioTrackHeader';
import AudioClipView from './AudioClipView';
```

把：

```ts
  const beats = projectBeats(project);
```

改为：

```ts
  const beats = Math.max(projectBeats(project), totalBeats(project));
```

在 header 列的 `{project.tracks.map((track) => (<TrackHeader ... />))}` 之后加入：

```tsx
            {project.audioTracks.map((track) => (
              <AudioTrackHeader
                key={track.id}
                track={track}
                selected={ui.selectedTrackId === track.id}
              />
            ))}
```

在时间线 MIDI 轨的 `{project.tracks.map((track) => (<Lane ... />))}` 之后加入：

```tsx
              {project.audioTracks.map((track) => (
                <div
                  key={track.id}
                  className={`lane audio-lane ${ui.selectedTrackId === track.id ? 'is-track-selected' : ''}`}
                  onPointerDown={() => store.select(track.id, null, false)}
                  style={{ backgroundSize: `${bpb * ui.zoom}px 100%, ${ui.zoom}px 100%` }}
                >
                  {track.clips.map((clip) => (
                    <AudioClipView
                      key={clip.id}
                      track={track}
                      clip={clip}
                      selected={ui.selectedClipId === clip.id}
                      zoom={ui.zoom}
                      maxBeats={beats}
                    />
                  ))}
                </div>
              ))}
```

把空态判断：

```tsx
                {project.tracks.length === 0 ? (
```

改为：

```tsx
                {project.tracks.length === 0 && project.audioTracks.length === 0 ? (
```

- [ ] **Step 4: 更新作品库计数**

`src/components/LibraryModal.tsx`:

```tsx
      {project.tracks.length === 0 && <span className="preview-empty">空白作品</span>}
```

改为：

```tsx
      {project.tracks.length + project.audioTracks.length === 0 && (
        <span className="preview-empty">空白作品</span>
      )}
```

```tsx
          <span>{record.project.tracks.length} 轨</span>
```

改为：

```tsx
          <span>{record.project.tracks.length + record.project.audioTracks.length} 轨</span>
```

```tsx
          {snapshot.project.tracks.length} 轨
```

改为：

```tsx
          {snapshot.project.tracks.length + snapshot.project.audioTracks.length} 轨
```

- [ ] **Step 5: 加样式**

`src/styles.css` 末尾加入：

```css
.audio-track-head .audio-kind {
  font-size: 11px;
  color: var(--muted);
  letter-spacing: 0.04em;
}

.audio-track-head .pan-label {
  font-size: 10px;
  color: var(--muted);
  letter-spacing: 0.04em;
}

.audio-clip .clip-top {
  position: relative;
  z-index: 1;
}

.audio-clip .audio-waveform {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 2px;
  width: 100%;
  height: calc(100% - 20px);
  opacity: 0.9;
  pointer-events: none;
}

.audio-lane {
  min-height: 48px;
}
```

- [ ] **Step 6: 类型检查与手动验证**

Run: `npm run typecheck`
Expected: PASS。

Run: `npm run dev`，在浏览器 console 注入一条音频轨（Task 8 前可临时）：

```js
const { store } = window.__musiccooker;
const p = store.state.project;
p.audioTracks.push({
  id: 'atrk_demo', kind: 'audio', name: 'demo', color: '#9ca3af',
  volume: 1, pan: 0, muted: false, solo: false,
  clips: [{
    id: 'aclip_demo', name: 'demo', assetId: 'imports/xxx/demo.wav',
    startBeat: 0, lengthBeats: 16, offsetSeconds: 0, sourceDuration: 8,
    sourceBpm: 120, gainDb: 0, fadeIn: 0, fadeOut: 0,
  }],
});
store.setProject(p);
```

确认时间线出现波形块，可拖动/裁剪/双击打开（检查器在 Task 9）。

- [ ] **Step 7: 提交**

```bash
git add src/components/AudioTrackHeader.tsx src/components/AudioClipView.tsx src/components/Arrangement.tsx src/components/LibraryModal.tsx src/styles.css
git commit -m "feat: render audio tracks and waveform clips"
```

---

### Task 8: 手动导入音频

**Files:**
- Create: `src/lib/audio-import.ts`
- Modify: `src/components/TopBar.tsx`
- Test: `tests/audio-import.test.ts`

**Interfaces:**
- Consumes: `POST /api/assets/import`（Task 2）、`createAudioTrack`/`createAudioClip`/`addAudioTrack`（Task 1）、`barsForAudio`。
- Produces: `uploadAudioFile(file)`、`buildImportedAudioTrack(fileName, assetId, duration, bpm)`、`barsForAudio(project, clip)`；TopBar「导入音频」。

- [ ] **Step 1: 写失败测试**

Create `tests/audio-import.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { barsForAudio, buildImportedAudioTrack } from '../src/lib/audio-import';
import { emptyProject } from '../src/lib/project';

describe('audio import helpers', () => {
  it('builds a track and clip from an uploaded file', () => {
    const { track, clip } = buildImportedAudioTrack(
      'vocals.wav',
      'imports/x/vocals.wav',
      60,
      120,
    );
    expect(track.name).toBe('vocals');
    expect(track.clips).toHaveLength(1);
    expect(clip.assetId).toBe('imports/x/vocals.wav');
    expect(clip.sourceBpm).toBe(120);
    expect(clip.lengthBeats).toBe(120);
  });

  it('extends project bars to cover the audio', () => {
    const project = emptyProject({ bars: 16 });
    const { clip } = buildImportedAudioTrack('vocals.wav', 'imports/x/v.wav', 60, 120);
    expect(barsForAudio(project, clip)).toBe(30);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/audio-import.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 创建 `src/lib/audio-import.ts`**

```ts
import type { AudioClip, AudioTrack, Project } from '../types';
import { beatsPerBar } from '../types';
import { createAudioClip, createAudioTrack } from './audio-project';

export async function uploadAudioFile(
  file: File,
): Promise<{ assetId: string; duration: number }> {
  const response = await fetch(
    `/api/assets/import?filename=${encodeURIComponent(file.name)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    },
  );
  if (!response.ok) throw new Error(`上传失败：${response.status}`);
  const data = (await response.json()) as { assetId?: string };
  if (!data.assetId) throw new Error('服务端没有返回 assetId');

  const ctx = new AudioContext();
  try {
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    return { assetId: data.assetId, duration: buffer.duration };
  } finally {
    await ctx.close();
  }
}

export function buildImportedAudioTrack(
  fileName: string,
  assetId: string,
  duration: number,
  bpm: number,
): { track: AudioTrack; clip: AudioClip } {
  const name = fileName.replace(/\.[^.]+$/, '') || '音频轨';
  const track = createAudioTrack(name, { color: '#9ca3af' });
  const clip = createAudioClip({ name: fileName, assetId, duration, bpm });
  track.clips.push(clip);
  return { track, clip };
}

export function barsForAudio(project: Project, clip: AudioClip): number {
  const bpb = beatsPerBar(project.timeSignature);
  return Math.max(project.bars, Math.ceil((clip.startBeat + clip.lengthBeats) / bpb));
}
```

- [ ] **Step 4: 更新 `src/components/TopBar.tsx`**

Import 增加：

```ts
import { addAudioTrack } from '../lib/audio-project';
import { barsForAudio, buildImportedAudioTrack, uploadAudioFile } from '../lib/audio-import';
```

在 `fileRef` 后加入：

```ts
  const audioFileRef = useRef<HTMLInputElement>(null);
```

在 `handleImport` 后加入：

```tsx
  const handleAudioImport = async (file: File | null) => {
    if (!file) return;
    setMenuOpen(false);
    try {
      store.toast('正在导入音频…', 'info');
      const { assetId, duration } = await uploadAudioFile(file);
      const { track, clip } = buildImportedAudioTrack(
        file.name,
        assetId,
        duration,
        store.state.project.bpm,
      );
      const withTrack = addAudioTrack(store.state.project, track);
      const bars = barsForAudio(withTrack, clip);
      playbackEngine.pause();
      store.setProject(
        { ...withTrack, bars },
        {
          history: true,
          ui: {
            selectedTrackId: track.id,
            selectedClipId: clip.id,
            showPianoRoll: false,
            audioInspectorClipId: clip.id,
          },
        },
      );
      store.toast(`已导入「${track.name}」`, 'success');
    } catch (error) {
      store.toast(`音频导入失败：${(error as Error).message}`, 'error');
    }
  };
```

在导出菜单「导入工程」按钮之前加入：

```tsx
              <button
                className="dropdown-item"
                onClick={() => {
                  setMenuOpen(false);
                  audioFileRef.current?.click();
                }}
              >
                <span className="di-icon">🎵</span>
                <span>
                  <b>导入音频</b>
                  <small>WAV / MP3 / FLAC → 音频轨</small>
                </span>
              </button>
```

在现有隐藏的工程 JSON input 后加入：

```tsx
      <input
        ref={audioFileRef}
        type="file"
        accept="audio/*"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          event.target.value = '';
          void handleAudioImport(file);
        }}
      />
```

- [ ] **Step 5: 运行测试与手动验证**

Run: `npx vitest run tests/audio-import.test.ts`
Expected: PASS（2 tests）。

Manual：

1. `npm run dev`。
2. 导出菜单 →「导入音频」→ 选 `~/github/makeAsong/output/smoke/song/smoke_full_mix.wav`。
3. 确认时间线出现音频轨和波形；按空格播放；调音量/静音/独奏；拖动/裁剪。
4. 导出 WAV，确认包含音频内容。

- [ ] **Step 6: 提交**

```bash
git add src/lib/audio-import.ts src/components/TopBar.tsx tests/audio-import.test.ts
git commit -m "feat: import local audio files as tracks"
```---

### Task 9: 音频片段检查器

**Files:**
- Create: `src/components/AudioInspector.tsx`
- Modify: `src/lib/audio-project.ts`
- Modify: `src/App.tsx`
- Modify: `src/styles.css`
- Test: `tests/audio-inspector.test.ts`

**Interfaces:**
- Consumes: `locateAnyClip`、`updateAudioClip`、`removeAudioClip`、`UiState.audioInspectorClipId`。
- Produces: `audioClipLimits(clip, projectBpm)`；双击音频片段打开检查器，可调增益/淡入/淡出/源偏移并删除。

- [ ] **Step 1: 写失败测试**

Create `tests/audio-inspector.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { audioClipLimits, createAudioClip } from '../src/lib/audio-project';

describe('audio clip limits', () => {
  it('derives max offset and max fade from the clip', () => {
    const clip = createAudioClip({
      name: 'vocals',
      assetId: 'imports/x/v.wav',
      duration: 10,
      bpm: 120,
    });
    clip.lengthBeats = 16;
    const limits = audioClipLimits(clip, 120);
    expect(limits.maxOffset).toBeCloseTo(9.95, 5);
    expect(limits.maxFade).toBeCloseTo(8, 5);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/audio-inspector.test.ts`
Expected: FAIL（`audioClipLimits` 不存在）。

- [ ] **Step 3: 在 `src/lib/audio-project.ts` 增加 `audioClipLimits`**

```ts
export function audioClipLimits(
  clip: AudioClip,
  projectBpm: number,
): { maxOffset: number; maxFade: number } {
  return {
    maxOffset: Math.max(0, clip.sourceDuration - 0.05),
    maxFade: Math.max(0, (clip.lengthBeats * 60) / projectBpm),
  };
}
```

- [ ] **Step 4: 创建 `src/components/AudioInspector.tsx`**

```tsx
import { store, useStore } from '../state/store';
import { locateAnyClip } from '../lib/edits';
import {
  audioClipLimits,
  removeAudioClip,
  updateAudioClip,
} from '../lib/audio-project';
import { X } from './Icons';

function NumberInput({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onFocus={() => store.beginHistory()}
        onBlur={() => store.endHistory()}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
        }}
      />
    </label>
  );
}

export default function AudioInspector() {
  const { project, ui } = useStore();
  const located = locateAnyClip(project, ui.audioInspectorClipId);
  if (!located || located.kind !== 'audio') return null;
  const { track, clip } = located;
  const limits = audioClipLimits(clip, project.bpm);

  const patch = (changes: Parameters<typeof updateAudioClip>[2]) => {
    store.setProject(updateAudioClip(project, clip.id, changes), { history: false });
  };

  return (
    <aside className="audio-inspector" role="dialog" aria-label="音频片段设置">
      <div className="audio-inspector-head">
        <div>
          <span className="eyebrow">音频片段</span>
          <b>{clip.name}</b>
          <small>{track.name}</small>
        </div>
        <button className="icon-btn small" title="关闭" onClick={() => store.closeAudioInspector()}>
          <X size={14} />
        </button>
      </div>

      <NumberInput
        label="增益（dB）"
        value={clip.gainDb}
        min={-60}
        max={12}
        step={0.5}
        onChange={(gainDb) => patch({ gainDb })}
      />
      <NumberInput
        label="淡入（秒）"
        value={clip.fadeIn}
        min={0}
        max={limits.maxFade}
        step={0.05}
        onChange={(fadeIn) => patch({ fadeIn })}
      />
      <NumberInput
        label="淡出（秒）"
        value={clip.fadeOut}
        min={0}
        max={limits.maxFade}
        step={0.05}
        onChange={(fadeOut) => patch({ fadeOut })}
      />
      <NumberInput
        label="源偏移（秒）"
        value={clip.offsetSeconds}
        min={0}
        max={limits.maxOffset}
        step={0.05}
        onChange={(offsetSeconds) => patch({ offsetSeconds })}
      />

      <div className="audio-inspector-actions">
        <button
          className="chip-btn"
          onClick={() => {
            store.setProject(removeAudioClip(project, clip.id), {
              history: true,
              ui: {
                selectedClipId: null,
                audioInspectorClipId: null,
                showPianoRoll: false,
              },
            });
            store.toast('音频片段已删除，可以撤销', 'info');
          }}
        >
          删除片段
        </button>
        <button className="chip-btn" onClick={() => store.closeAudioInspector()}>
          完成
        </button>
      </div>
    </aside>
  );
}
```

- [ ] **Step 5: 在 `src/App.tsx` 渲染检查器**

Import 增加：

```ts
import AudioInspector from './components/AudioInspector';
```

在 `{ui.showPianoRoll && <PianoRoll />}` 后加入：

```tsx
          {ui.audioInspectorClipId && <AudioInspector />}
```

- [ ] **Step 6: 加样式**

`src/styles.css` 末尾加入：

```css
.audio-inspector {
  position: fixed;
  right: 24px;
  bottom: 24px;
  width: 280px;
  z-index: 60;
  display: grid;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--line-strong);
  border-radius: 14px;
  background: rgba(16, 16, 24, 0.96);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
}

.audio-inspector-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.audio-inspector-head b {
  display: block;
  color: var(--text);
  font-size: 13px;
}

.audio-inspector-head small {
  display: block;
  color: var(--muted);
  font-size: 11px;
  margin-top: 2px;
}

.audio-inspector label {
  display: grid;
  gap: 4px;
  font-size: 11px;
  color: var(--muted);
}

.audio-inspector input {
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.03);
  color: var(--text);
}

.audio-inspector-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}
```

- [ ] **Step 7: 运行测试与手动验证**

Run: `npx vitest run tests/audio-inspector.test.ts`
Expected: PASS（1 test）。

Run: `npm run typecheck`
Expected: PASS。

Manual：

1. 导入音频后双击片段，确认右下角出现检查器。
2. 改增益/淡入/淡出/源偏移，按空格播放确认生效。
3. 点「删除片段」，确认时间线移除且可撤销。
4. 按 Escape 关闭检查器。

- [ ] **Step 8: 提交**

```bash
git add src/components/AudioInspector.tsx src/lib/audio-project.ts src/App.tsx src/styles.css tests/audio-inspector.test.ts
git commit -m "feat: add audio clip inspector"
```

---

### Task 10: 回归、构建与验收

**Files:**
- No new files; fix any issues found.

- [ ] **Step 1: 跑完整测试**

Run: `npm test`
Expected: PASS（现有 4 个测试文件 + `audio-model`/`audio-edits`/`audio-schedule`/`audio-export`/`audio-import`/`audio-inspector`）。

- [ ] **Step 2: 类型检查与生产构建**

Run: `npm run typecheck`
Expected: PASS，无 unused import/参数错误。

Run: `npm run build`
Expected: PASS，`dist/` 生成。

- [ ] **Step 3: 手动验收**

1. `npm run dev`，打开 http://localhost:5173。
2. 导出菜单 →「导入音频」，导入 `~/github/makeAsong/output/smoke/song/smoke_full_mix.wav`。
3. 确认：
   - 时间线出现音频轨，波形渲染。
   - 按空格播放，音频与 MIDI 同步；暂停/继续/循环/seek 不叠加、不爆音。
   - 拖动改位置、拖右边缘裁剪；按住 `Alt` 关闭吸附。
   - 音量、声像滑杆、M 静音、S 独奏生效。
   - 双击片段打开检查器；改增益/淡入/淡出/源偏移并播放确认。
   - 导出 WAV，确认包含音频轨与 MIDI 轨。
   - 删除音频片段/音频轨，确认可撤销。
4. 回归：
   - 载入示例工程「夜雨 Lo-fi」，播放、AI 编曲、钢琴卷帘、MIDI 导出、工程 JSON 导出/导入均正常。
   - 作品库中轨道计数包含音频轨。

- [ ] **Step 4: 修复发现的问题**

若类型检查/构建/手动验收有问题，按错误信息修复，然后重新跑 Step 1–3。

- [ ] **Step 5: 提交收尾**

```bash
git status --short
git add src server tests
git commit -m "chore: verify audio track foundation"
```

---

## 阶段 1 验收标准

- [ ] 导入 WAV 后生成 `AudioTrack` + `AudioClip`，工程保存/刷新后仍能加载。
- [ ] 时间线显示波形，片段可拖动、裁剪、选中、删除。
- [ ] 播放/暂停/循环/seek 与现有 MIDI 同步，无叠加或爆音。
- [ ] 音量、声像、静音、独奏、增益、淡入淡出、源偏移生效。
- [ ] 导出 WAV 同时包含 MIDI 轨与音频轨；有音频时 48kHz。
- [ ] 原有 AI 编曲、钢琴卷帘、MIDI 导出、工程 JSON 导入导出不回归。
- [ ] 服务端拒绝路径穿越；上传/下载支持 Range。

## 后续阶段（不在本计划内）

- 阶段 2：`/api/music/*`、ACE-Step 代理、内嵌生成、Demucs 4 轨、自动建工程。
- 阶段 3：后台乐器展开、能量检测、动态加轨、进度/取消。