# MusicCooker × ACE-Step：AI 音乐编辑设计

- 日期：2026-12-10
- 状态：待评审
- 范围：MusicCooker 新增音频轨与内嵌生成；ACE-Step 作为本机生成/分轨服务
- 目标用户：本机单用户（macOS，Apple Silicon）

## 1. 目标

把 ACE-Step 的「生成整曲 + 分轨」能力嵌进 MusicCooker，让用户在一个页面里完成：

1. 输入描述、歌词、时长，生成一首带人声的完整歌曲。
2. 自动得到 4 条分轨（人声/鼓/贝斯/其他），立即在时间线上编辑。
3. 后台继续把「实际发声的乐器」逐类展开成独立轨道。
4. 和 MusicCooker 原有的 MIDI/编曲轨一起播放、混音、导出 WAV。

## 2. 非目标（第一版不做）

- 真实 time-stretch / 变速不变调。
- MIDI 文件导入、录音、样本级波形编辑。
- 音频轨 EQ、压缩、侧链等专业混音链。
- 多用户、云端部署、权限系统。
- 自动歌词生成（ACE-Step 能生成时直接用，不单独做歌词编辑器）。
- 工程 JSON 内嵌音频；导出「带音频的工程包」。

## 3. 核心工作流

```
输入描述/歌词/时长
      │
      ▼
ACE-Step 生成整曲（text2music）
      │
      ▼
下载 mix.wav → Demucs 4 轨 → 自动新建工程、入轨
      │
      ├─ 用户立即编辑：移动/裁剪/音量/静音/淡入淡出/导出
      │
      ▼
后台乐器展开：逐类 ACE-Step extract → 能量检测 → 非静音则加轨
```

## 4. 总体架构

```
┌─ 浏览器（React）──────────────────────────────┐
│ 工程状态 / 时间线编辑 / 播放 / 离线导出        │
│ 只调用本机 Node API，不直连 ACE-Step           │
└──────────────────┬───────────────────────────┘
                   │ /api/music/*、/api/assets/*
┌─ MusicCooker Node 服务（8788）───────────────┐
│ 任务编排 / 轮询 ACE-Step / 文件落盘           │
│ Demucs、ffmpeg 子进程 / 静态资源 / 路径校验   │
└──────────────────┬───────────────────────────┘
                   │ HTTP
┌─ ACE-Step API（8001）────────────────────────┐
│ release_task / query_result / v1/audio       │
│ acestep-v15-xl-base + acestep-5Hz-lm-4B      │
└──────────────────────────────────────────────┘
```

### 职责边界

- **浏览器**：拥有工程状态、编辑操作、实时播放、离线导出。不持有 ACE-Step 地址，不直接发长任务。
- **Node**：唯一的编排层。负责创建/轮询/取消任务，调用 Demucs/ffmpeg，落盘资产，提供文件服务，做路径校验。
- **ACE-Step**：黑盒 HTTP 服务，负责 `text2music` 和 `extract`。

### 数据流

1. 浏览器 `POST /api/music/generate` → Node 创建 job → 调 ACE-Step `/release_task`。
2. Node 轮询 `/query_result`，成功后用 `/v1/audio?path=...` 下载 `mix.wav`。
3. Node 跑 Demucs 4 轨，测能量，写 `job.json`。
4. 浏览器轮询 `GET /api/music/jobs/:id`，完成后新建工程、加载音频轨。
5. 用户编辑；导出时浏览器从 `/api/assets/*` 拉音频，用 `OfflineAudioContext` 混合。
6. 后台展开：Node 逐类调 `extract`，下载、测能量、追加轨道并更新 `job.json`。

## 5. 数据模型与迁移

### 5.1 轨道模型（并行数组）

现有 `project.tracks` 继续只放 MIDI 轨；新增 `project.audioTracks` 放音频轨。两条编辑路径互不干扰，AI/编曲/钢琴卷帘/MIDI 导出不需要理解音频轨。

```ts
interface Project {
  version: 2;
  // ...existing fields
  tracks: Track[];          // MIDI only（现有类型，instrument/clips 不变）
  audioTracks: AudioTrack[];
}

interface AudioTrack {
  id: string;
  kind: 'audio';
  name: string;
  color: string;
  volume: number;   // 0..1.3
  pan: number;      // -1..1
  muted: boolean;
  solo: boolean;
  clips: AudioClip[];
}

interface AudioClip {
  id: string;
  name: string;
  assetId: string;          // "<jobId>/stems/vocals.wav"
  startBeat: number;        // 时间线位置（拍）
  lengthBeats: number;      // 对齐/视觉长度（拍）
  offsetSeconds: number;    // 源音频裁剪起点
  sourceDuration: number;   // 源音频总长（秒）
  sourceBpm: number;        // 生成时的 BPM
  gainDb: number;           // 片段增益
  fadeIn: number;           // 秒
  fadeOut: number;          // 秒
}
```

- `audioTracks` 的音频轨排在 MIDI 轨之后（阶段 1）；后续可加 `order` 字段做混排。
- `selectedTrackId` / `selectedClipId` 同时搜索两个数组；ID 全局唯一。
- `totalBeats`、`cloneProject`、`ensureProjectShape` 都要覆盖 `audioTracks`。

### 5.2 工程版本

- 新工程写 `version: 2`，并初始化 `audioTracks: []`。
- 读取 v1 时补 `audioTracks: []`，`tracks` 保持原样；`looksLikeProject` 与 `library.ts` 的 `projectLooksValid` 都接受 v1 和 v2，并在载入时迁移到 v2。
- 导入 v1 JSON 同样迁移；导入 v2 原样校验。
- `sanitizeTrack` 继续处理 MIDI；新增 `sanitizeAudioTrack` / `sanitizeAudioClip`，`ensureProjectShape` 同时处理两个数组。

### 5.3 BPM 规则

```ts
playbackRate = project.bpm / clip.sourceBpm;
outputSeconds = clip.lengthBeats * 60 / project.bpm;
sourceSeconds = clip.lengthBeats * 60 / clip.sourceBpm;
```

- 默认建工程时 `project.bpm = metadata.bpm`，所以原速播放。
- 导入音频时若拿不到 `sourceBpm`，用当前工程 BPM 填充。
- 用户改 BPM 时音频跟随（会有音高变化），音频检查器里提示「变速会改变音高」。
- 第一版不做变速不变调。

### 5.4 波形

- 不写进工程 JSON。
- 浏览器解码 `AudioBuffer` 后计算约 600 个峰值，存运行时 `Map<assetId, Float32Array>`。
- 刷新后重新解码/计算；加载前显示占位条。

### 5.5 资产目录

```
data/generated/<jobId>/
  mix.wav
  stems/vocals.wav
  stems/drums.wav
  stems/bass.wav
  stems/other.wav
  stems/<instrument>.wav       # 展开后追加
  job.json
```

- 工程只存 `assetId`，不存 blob。
- 删除作品不立即删除资产，避免共享引用误删；第一版手动清理。
- 资产丢失时轨道显示「音频丢失」，可删除或重新关联（重新关联为后续能力，第一版只提供删除）。

### 5.6 资产服务安全

- `GET /api/assets/:assetId`，`assetId` 形如 `<jobId>/<相对路径>`。
- 服务端 `path.resolve` 后必须位于 `data/generated` 下；拒绝 `..`、绝对路径、空段。
- 返回 `Content-Type: audio/wav`，支持 `Range`，`Cache-Control: no-store`。

## 6. 播放与导出

### 6.1 播放调度

在 `PlaybackEngine` 增加：

```ts
audioBuffers: Map<string, Promise<AudioBuffer>>;
activeSources: AudioBufferSourceNode[];
```

- 音频 buffer 首次播放时异步加载；加载失败的轨道静音并 toast。
- session 重建时停止并断开所有 `activeSources`。
- 调度公式：

```ts
const rate = project.bpm / clip.sourceBpm;
const secondsPerBeat = 60 / project.bpm;
const when = startedAt + (clip.startBeat - startBeat) * secondsPerBeat;
const offset = clip.offsetSeconds;
const duration = Math.min(
  clip.lengthBeats * 60 / clip.sourceBpm,
  clip.sourceDuration - offset,
);
source.start(when, offset, duration);
source.playbackRate.value = rate;
```

- 片段起点早于当前播放位置时，按已过去的时间推进 offset；完全结束则跳过。
- 淡入/淡出用 `GainNode` 自动化，作用在 `outputSeconds` 上；片段增益 `gainDb` 在进入轨道总线前应用。
- 音频接 `createTrackBus`，复用音量/声像/静音/独奏；音频轨混响发送为 0。
- 循环/改 BPM/暂停后恢复：沿用现有 session 重建逻辑，音频源重排。

### 6.2 离线导出

- `renderProjectToBuffer` 先 `fetch('/api/assets/...')` → `decodeAudioData`。
- 有音频轨时 `OfflineAudioContext` 用 48kHz；否则保持 44.1kHz。
- 音频源接对应 `TrackBus`，MIDI 仍走 `playVoice`，汇入同一 master chain。
- 总时长 = `max(工程拍数, 音频片段结束拍)` + 4 秒尾音。
- 缺失资产跳过并记录警告；导出仍继续。

### 6.3 边界情况

| 情况 | 处理 |
|---|---|
| `offset + duration > sourceDuration` | 截断到源末尾 |
| 片段起点 < 0 或长度 ≤ 0 | 导入/编辑时 clamp 到 0.05 拍 |
| 播放中改 BPM | 重建 session，按新 rate 重排 |
| 循环 | 每次循环重建 session，避免叠加 |
| 采样率不一致 | 交给 `AudioBufferSourceNode` 重采样 |
| 资产 404 | 轨道标记缺失，不阻塞其他轨 |

## 7. 生成与分轨编排

### 7.1 Node 端点

| 方法 | 路径 | 作用 |
|---|---|---|
| POST | `/api/music/generate` | 创建生成任务，返回 `jobId` |
| GET | `/api/music/jobs/:id` | 状态、阶段、进度、轨道清单 |
| POST | `/api/music/jobs/:id/expand` | 手动触发乐器展开 |
| POST | `/api/music/jobs/:id/cancel` | 取消任务/子进程 |
| GET | `/api/assets/:assetId` | 音频文件（支持 Range） |
| GET | `/api/health/ace` | ACE-Step 健康检查 |

生成请求体：

```json
{
  "caption": "温暖的中文流行抒情歌，钢琴与弦乐，男声",
  "lyrics": "[verse] ...",
  "duration": 120,
  "vocalLanguage": "zh",
  "bpm": null,
  "thinking": true,
  "model": "acestep-v15-xl-base",
  "autoExpand": true
}
```

### 7.2 任务状态机

```
queued → generating → downloading → separating → ready
   │          │             │            │
   └──────────┴─────────────┴────────────┴──→ failed
   └─────────────────────────────────────────→ cancelled
```

- `progress` 0–100；`phase` 用于 UI 文案。
- 每次状态变化写 `job.json`。
- 浏览器每 1–2 秒轮询；第一版不用 SSE。

`job.json` 结构：

```json
{
  "id": "job_...",
  "status": "ready",
  "phase": "separating",
  "progress": 100,
  "createdAt": 0,
  "updatedAt": 0,
  "params": {},
  "aceTaskId": "...",
  "metadata": {
    "bpm": 92,
    "keyScale": "C major",
    "timeSignature": "4/4",
    "duration": 120
  },
  "assets": {
    "mix": "mix.wav",
    "stems": { "vocals": "stems/vocals.wav" }
  },
  "tracks": [
    { "kind": "audio", "name": "vocals", "assetId": "job_x/stems/vocals.wav", "sourceBpm": 92 }
  ],
  "expansion": {
    "status": "running",
    "candidates": ["guitar", "keyboard"],
    "completed": ["drums"]
  },
  "error": null
}
```

### 7.3 ACE-Step 调用

生成：

```json
POST {ACESTEP_API_URL}/release_task
{
  "task_type": "text2music",
  "prompt": "<caption>",
  "lyrics": "<lyrics>",
  "audio_duration": 120,
  "vocal_language": "zh",
  "thinking": true,
  "audio_format": "wav",
  "model": "acestep-v15-xl-base"
}
```

轮询：

```json
POST {ACESTEP_API_URL}/query_result
{ "task_id": "<id>" }
```

- 间隔 2 秒，超时 20 分钟。
- `status=1` 取音频路径，`GET /v1/audio?path=...` 下载。
- 从结果读取 BPM/调性/时长；缺失则 ffprobe + 默认 90 BPM。

### 7.4 Demucs 4 轨

```bash
demucs -n htdemucs -o <jobDir>/demucs <jobDir>/mix.wav
```

- 输出 `<jobDir>/demucs/htdemucs/mix/{vocals,drums,bass,other}.wav`。
- 重命名/移动到 `<jobDir>/stems/`。
- 首次运行会下载模型；失败则只保留 `mix.wav` 一条轨，并提示安装/检查 Demucs。

### 7.5 能量检测

- `ffmpeg -i <stem> -af volumedetect -f null -`。
- 解析 `mean_volume`；低于 `-45 dB` 视为静音，不建轨。
- 阈值可通过 `MUSICCOOKER_SILENCE_DB` 调整。

### 7.6 乐器展开

- 候选来源：
  1. 从 caption 解析乐器词：piano、guitar、bass、drums、strings、synth、keyboard、brass、woodwinds、percussion、fx、backing_vocals。
  2. 补默认列表（drums、bass、guitar、keyboard）。
  3. 去重，排除已有轨道。
- 串行调用：

```json
{
  "task_type": "extract",
  "src_audio_path": "<temp>/musiccooker/<jobId>/mix.wav",
  "track_name": "guitar",
  "audio_format": "wav",
  "model": "acestep-v15-xl-base"
}
```

- **路径限制**：ACE-Step 的 `validate_audio_path` 只允许系统 temp 下的绝对路径或相对路径。Node 把 `mix.wav` 复制到 `os.tmpdir()/musiccooker/<jobId>/mix.wav` 后传绝对路径。
- 下载每个 stem，测能量；非静音才追加 `AudioTrack`，写入 `job.json`。
- 进度 = 已处理候选 / 总候选；支持取消；单个失败跳过。
- 展开出的轨道与 Demucs 的 `other` 并存；`other` 里仍含这些乐器，用户可静音 `other` 避免重复。
- 默认生成后自动展开；`autoExpand=false` 时只做 4 轨。

### 7.7 启动与健康检查

`scripts/start-ace-api.sh`：

```bash
uv run --project "$ACESTEP_PROJECT_DIR" acestep-api \
  --config_path acestep-v15-xl-base \
  --lm_model_path acestep-5Hz-lm-4B \
  --backend mlx --port 8001
```

- MusicCooker 启动时和每次生成前请求 `GET /health`。
- 失败时返回明确错误，UI 显示启动命令。

### 7.8 失败与重试

- ACE-Step 不可达：不创建任务，直接 503。
- 生成/下载失败：重试 2 次（间隔 2s、5s），仍失败则 `failed`。
- Demucs 缺失：保留整曲轨 + 提示。
- 单个 extract 失败：跳过，不影响其他轨。
- Node 重启：未完成任务标记 `failed`，第一版不自动续跑。

## 8. 界面与交互

### 8.1 AI 面板

顶部加分段控件：

```
[ AI 编曲 ]  [ AI 生成 ]
```

「AI 生成」表单：

- 描述（多行，必填）
- 歌词（可折叠，可空）
- 时长（30–300 秒滑块 + 数字）
- 语言（zh/en/ja/ko…）
- 高级（折叠）：BPM、调性、thinking、模型
- 生成按钮；生成中变为阶段进度条

阶段文案：

```
提交任务 → 生成中（已用时）→ 下载音频 → 分离 4 轨 → 完成
```

成功后自动：

- 在当前工作区新建作品，名称取描述前 20 字。
- BPM/调性/时长用 ACE-Step 元数据。
- 音频轨按 `vocals / drums / bass / other` 顺序放入。
- 切换到新作品。

### 8.2 时间线

- 音频片段显示波形，颜色按乐器映射。
- 拖动改位置；拖左右边缘裁剪；默认吸附 1/4 拍，按住 `Alt` 关闭。
- 双击打开音频检查器：增益、淡入、淡出、源偏移、时长。
- 轨道头沿用音量/声像/静音/独奏；音频轨用图标区分，不显示乐器下拉。
- 音频轨参与静音/独奏；不显示钢琴卷帘入口。

### 8.3 乐器展开

- 顶部可折叠 chip：`分轨中 3/8`。
- 点开显示候选列表和状态：等待 / 分离中 / 已加入 / 静音跳过 / 失败。
- 「取消展开」停止后续任务。
- 展开出的轨道插入到 `other` 下方；用户可重命名/删除。

### 8.4 错误态

- ACE-Step 未启动：顶部黄色横幅 + 启动命令 + 重试连接。
- 任务失败：卡片显示阶段与错误摘要，保留参数，一键重试。
- 资产缺失：轨道显示「音频丢失」+ 删除按钮。
- 移动端：生成表单全屏抽屉；时间线横向滚动，轨道头固定。

## 9. 配置与启动

环境变量：

```
MUSICCOOKER_API_PORT=8788
ACESTEP_API_URL=http://127.0.0.1:8001
ACESTEP_PROJECT_DIR=/Users/zhongpao/github/makeAsong/ACE-Step-1.5
MUSICCOOKER_DATA_DIR=./data/generated
MUSICCOOKER_TMP_DIR=<系统临时目录>/musiccooker
MUSICCOOKER_SILENCE_DB=-45
DEMUCS_CMD=demucs
FFMPEG_CMD=ffmpeg
ACESTEP_MODEL=acestep-v15-xl-base
```

依赖：Node ≥ 20.19、ffmpeg、Demucs（`uv tool install demucs`，确保 `demucs` 在 PATH）、ACE-Step API。

启动：

```bash
# 终端 1：ACE-Step API
./scripts/start-ace-api.sh

# 终端 2：MusicCooker
npm run dev
```

**内存注意**：ACE-Step 的 7860 WebUI 和 8001 API 会各自加载一份 4B 模型。48GB 机器不要同时开；集成模式只用 8001，需要 WebUI 时先停 API。

## 10. 阶段计划

### 阶段 1：音频轨地基

交付：

- 工程 v2 + v1 迁移。
- `AudioTrack/AudioClip`、sanitize/ensure。
- 资产服务与路径校验。
- 波形、播放调度、淡入淡出、音量/声像/静音/独奏。
- 离线导出。
- 手动导入 WAV。
- 音频检查器。

验收：

- 导入 48kHz WAV，与 MIDI 同步播放。
- 裁剪/移动/音量/静音/淡入淡出生效。
- 导出 WAV 时长与内容正确。
- 原有 MIDI 功能回归通过。

### 阶段 2：内嵌生成

交付：

- `/api/music/*`、任务状态机、ACE-Step 代理、资产落盘。
- AI 面板「AI 生成」页。
- 自动建工程 + 4 轨（Demucs）。
- 健康检查、失败重试、取消。

验收：

- 空工程输入描述/歌词 → 4 条对齐音频轨。
- 20 秒样片全流程 < 2 分钟。
- ACE-Step 未启动时提示明确。
- 失败可重试。

### 阶段 3：乐器展开

交付：

- 乐器候选解析。
- 串行 `extract` + 能量检测 + 动态加轨。
- 展开进度/取消。
- 设置项「生成后自动展开」。

验收：

- 至少一个非静音乐器被追加。
- 静音 stem 被跳过。
- 取消后不再新建任务。
- 单个失败不影响其他轨。

## 11. 测试策略

### 单元测试（vitest）

- `beatToSeconds` / `playbackRate` / `offset+duration` 裁剪边界。
- 淡入淡出 gain 自动化目标值。
- v1→v2 迁移、`sanitizeTrack` 对音频轨的处理。
- `/api/assets` 路径穿越拒绝。
- 任务状态机合法/非法迁移。
- ffmpeg `mean_volume` 解析与阈值判断。

### 集成测试

- mock ACE-Step HTTP（release/query/audio）+ 假 Demucs 脚本，跑 Node 全流程。
- 断言 `job.json` 的轨道清单、资产路径、状态。
- mock 失败/超时/取消路径。

### 手动测试

- M4 Pro 上生成 20 秒样片，检查 4 轨、编辑、导出、试听。
- 触发一次乐器展开，确认非静音轨追加、静音轨跳过。
- 关闭 ACE-Step，确认 UI 错误提示。

### 回归

- AI 编曲、钢琴卷帘、MIDI 导出、工程导入导出、存档点。

## 12. 风险与缓解

| 风险 | 缓解 |
|---|---|
| 8001 与 7860 同时加载 4B 模型导致 OOM | 文档明确不要同时开；集成模式只用 8001 |
| Demucs 在 MPS 上部分算子回退 CPU | 尽早实测；必要时用 CPU 并提示耗时 |
| ACE-Step Extract 细分乐器质量不稳定 | 视为尽力而为；能量过滤；保留 4 轨兜底 |
| `validate_audio_path` 拒绝项目目录 | 复制到系统 temp 后传绝对路径；备选 multipart |
| 长任务轮询丢失/Node 重启 | 写 `job.json`；重启后标记失败，可重试 |
| 资产被删/移动 | 轨道显示缺失；第一版只允许删除轨道 |
| BPM 变化导致音频变调 | 检查器提示；第一版不支持变速不变调 |
| 首次 Demucs 下载模型慢 | 启动时预下载；UI 显示进度 |

## 13. 验收标准（整体）

1. 用户能在 MusicCooker 内完成「输入描述 → 生成 → 4 轨入轨 → 编辑 → 导出」闭环。
2. 生成的音频轨与工程 BPM 对齐；移动/裁剪/音量/静音/淡入淡出生效。
3. 后台能把至少一个非静音乐器展开成独立轨道；静音/失败不影响主流程。
4. ACE-Step 不可用、任务失败、资产缺失都有可理解的提示和恢复路径。
5. 原有符号编曲、钢琴卷帘、MIDI/WAV 导出不回归。

## 14. 附录：乐器映射

| track_name | 中文 | 颜色 |
|---|---|---|
| vocals | 人声 | `#f472b6` |
| backing_vocals | 和声 | `#fb7185` |
| drums | 鼓 | `#fb923c` |
| bass | 贝斯 | `#60a5fa` |
| guitar | 吉他 | `#4ade80` |
| keyboard | 键盘 | `#facc15` |
| strings | 弦乐 | `#a78bfa` |
| synth | 合成器 | `#22d3ee` |
| percussion | 打击乐 | `#f59e0b` |
| brass | 铜管 | `#eab308` |
| woodwinds | 木管 | `#34d399` |
| fx | 效果 | `#94a3b8` |
| other | 其他 | `#9ca3af` |