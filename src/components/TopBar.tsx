import { useEffect, useRef, useState } from 'react';
import { projectBeats } from '../types';
import { store, useStore } from '../state/store';
import { playbackEngine } from '../audio/engine';
import { withProject } from '../lib/edits';
import { addAudioTrack, clampAudioFades } from '../lib/audio-project';
import { barsForAudio, buildImportedAudioTrack, uploadAudioFile } from '../lib/audio-import';
import { formatPosition } from '../lib/format';
import { createDemoProject } from '../lib/styles';
import { emptyProject } from '../lib/project';
import { libraryStore } from '../state/library';
import { archiveCurrentProject, notifyArchiveResult, openLibrary } from '../state/actions';
import { exportProjectFile, importProjectFile } from '../state/persistence';
import { renderProjectToWav } from '../audio/export';
import { downloadMidi } from '../audio/midi';
import {
  ChevronDown,
  Download,
  Grid,
  Loop,
  Metronome,
  Pause,
  Play,
  Redo,
  Rewind,
  Save,
  Settings,
  Sparkles,
  Stop,
  Undo,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from './Icons';
import NumberField from './NumberField';

interface Props {
  isPlaying: boolean;
  onTogglePlay: () => void;
}

const KEY_OPTIONS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

function TimeReadout() {
  const { project } = useStore();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const position = playbackEngine.getPosition();
      if (ref.current) ref.current.textContent = formatPosition(position, project.timeSignature);
      raf = window.requestAnimationFrame(tick);
    };
    tick();
    return () => window.cancelAnimationFrame(raf);
  }, [project.timeSignature]);
  return <span className="time-value" ref={ref}>001.1.1</span>;
}

export default function TopBar({ isPlaying, onTogglePlay }: Props) {
  const { project, ui, past, future } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const audioFileRef = useRef<HTMLInputElement>(null);
  const beatCount = projectBeats(project);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  const setBpm = (bpm: number) => {
    store.setProject(clampAudioFades(withProject(project, { bpm })), { history: false });
  };

  const toggleLoop = () => {
    const enabled = !ui.loopEnabled;
    store.setUi({
      loopEnabled: enabled,
      loopStart: enabled && ui.loopEnd <= ui.loopStart ? 0 : ui.loopStart,
      loopEnd: enabled && ui.loopEnd <= ui.loopStart ? beatCount : ui.loopEnd,
    });
  };

  const updateZoom = (delta: number) => {
    store.setUi({ zoom: Math.max(14, Math.min(96, ui.zoom + delta)) });
  };

  const handleExportWav = async () => {
    if (exporting) return;
    setMenuOpen(false);
    setExporting('正在渲染音频…');
    store.toast('正在离线渲染 WAV，大约需要几秒钟…', 'info');
    try {
      const blob = await renderProjectToWav(store.state.project, (message) => {
        store.toast(message, 'error');
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${project.name || 'musiccooker'}.wav`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 3000);
      store.toast(`已导出 WAV（${project.bars} 小节）`, 'success');
    } catch (error) {
      store.toast(`音频导出失败：${(error as Error).message}`, 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleImport = async (file: File | null) => {
    if (!file) return;
    try {
      const imported = await importProjectFile(file);
      const added = libraryStore.importProject(imported);
      playbackEngine.pause();
      store.resetProject(added);
      store.toast(`已导入《${added.name}》到当前工作区`, 'success');
    } catch (error) {
      store.toast(`导入失败：${(error as Error).message}`, 'error');
    }
  };

  const handleAudioImport = async (file: File | null) => {
    if (!file) return;
    setMenuOpen(false);
    const projectId = store.state.project.id;
    try {
      store.toast('正在导入音频…', 'info');
      const { assetId, duration } = await uploadAudioFile(file);
      if (store.state.project.id !== projectId) {
        store.toast('工程已切换，本次音频导入已取消', 'info');
        return;
      }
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

  const handleArchive = () => {
    notifyArchiveResult(archiveCurrentProject());
  };

  const newProject = () => {
    setMenuOpen(false);
    playbackEngine.pause();
    const project = emptyProject({
      name: '未命名作品',
      bpm: store.state.project.bpm,
      keyRoot: store.state.project.keyRoot,
      keyMode: store.state.project.keyMode,
      bars: 16,
    });
    const added = libraryStore.createProject(project);
    store.resetProject(added);
    store.toast('已新建空白作品，保存在当前工作区', 'info');
  };

  const loadDemo = () => {
    setMenuOpen(false);
    playbackEngine.pause();
    const demo = libraryStore.createProject(createDemoProject());
    store.resetProject(demo);
    store.toast('示例工程「夜雨 Lo-fi」已保存到当前工作区', 'success');
  };

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">
          <span className="brand-glyph">♪</span>
        </div>
        <div className="brand-copy">
          <div className="brand-name">
            MusicCooker <span className="brand-tag">AI 音乐厨房</span>
          </div>
          <input
            className="song-title"
            value={project.name}
            aria-label="曲名"
            spellCheck={false}
            onChange={(event) => store.setProject(withProject(project, { name: event.target.value.slice(0, 40) }), { history: false })}
          />
        </div>
      </div>

      <button className="library-btn" title="作品库与工作区（⌘O）" onClick={openLibrary}>
        <Grid size={15} />
        <span>作品库</span>
      </button>

      <div className="transport">
        <button
          className="icon-btn"
          title="回到开头"
          onClick={() => {
            playbackEngine.seek(0);
          }}
        >
          <Rewind size={17} />
        </button>
        <button className="play-btn" title={isPlaying ? '暂停（空格）' : '播放（空格）'} onClick={onTogglePlay}>
          {isPlaying ? <Pause size={19} /> : <Play size={19} />}
        </button>
        <button
          className="icon-btn"
          title="停止"
          onClick={() => {
            playbackEngine.stop();
            playbackEngine.seek(0);
          }}
        >
          <Stop size={15} />
        </button>
        <div className="transport-sep" />
        <button className={`icon-btn ${ui.loopEnabled ? 'is-on' : ''}`} title="循环播放" onClick={toggleLoop}>
          <Loop size={17} />
        </button>
        <button
          className={`icon-btn ${ui.metronome ? 'is-on' : ''}`}
          title="节拍器"
          onClick={() => store.setUi({ metronome: !ui.metronome })}
        >
          <Metronome size={17} />
        </button>
        <div className="time-display" title="当前小节 / 全曲小节">
          <TimeReadout />
          <span className="time-total">/ {String(project.bars).padStart(3, '0')}</span>
        </div>
      </div>

      <div className="groove">
        <label className="field bpm-field">
          <span className="field-label">BPM</span>
          <NumberField value={project.bpm} min={40} max={220} onCommit={setBpm} className="number-input bpm-input" />
        </label>
        <div className="field key-field" title="调性用于 AI 生成与显示；切换不会自动移动已有音符">
          <span className="field-label">调性</span>
          <div className="key-controls">
            <select
              value={project.keyRoot}
              aria-label="主音"
              onChange={(event) => store.setProject(withProject(project, { keyRoot: event.target.value }), { history: false })}
            >
              {[...new Set([project.keyRoot, ...KEY_OPTIONS])].map((root) => (
                <option key={root} value={root}>
                  {root}
                </option>
              ))}
            </select>
            <div className="mode-toggle">
              <button
                className={project.keyMode === 'major' ? 'active' : ''}
                onClick={() => store.setProject(withProject(project, { keyMode: 'major' }), { history: true })}
              >
                大调
              </button>
              <button
                className={project.keyMode === 'minor' ? 'active' : ''}
                onClick={() => store.setProject(withProject(project, { keyMode: 'minor' }), { history: true })}
              >
                小调
              </button>
            </div>
          </div>
        </div>
        <label className="field ts-field">
          <span className="field-label">拍号</span>
          <select
            value={project.timeSignature.join('/')}
            onChange={(event) => {
              const [num, den] = event.target.value.split('/').map(Number);
              store.setProject(withProject(project, { timeSignature: [num, den] }), { history: true });
            }}
          >
            <option value="4/4">4/4</option>
            <option value="3/4">3/4</option>
            <option value="6/8">6/8</option>
            <option value="2/4">2/4</option>
          </select>
        </label>
      </div>

      <div className="top-actions">
        <div className="zoom-control">
          <button className="icon-btn small" title="缩小时间线" onClick={() => updateZoom(-4)}>
            <ZoomOut size={15} />
          </button>
          <span className="zoom-value">{Math.round(ui.zoom)}</span>
          <button className="icon-btn small" title="放大时间线" onClick={() => updateZoom(4)}>
            <ZoomIn size={15} />
          </button>
        </div>
        <div className="action-sep" />
        <button className="icon-btn" title="撤销（⌘Z）" disabled={past.length === 0} onClick={() => store.undo()}>
          <Undo size={17} />
        </button>
        <button className="icon-btn" title="重做（⇧⌘Z）" disabled={future.length === 0} onClick={() => store.redo()}>
          <Redo size={17} />
        </button>
        <div className="menu-wrap" ref={menuRef}>
          <button className={`icon-btn wide ${menuOpen ? 'is-on' : ''}`} onClick={() => setMenuOpen((open) => !open)}>
            <Download size={16} />
            <span className="btn-label">导出</span>
            <ChevronDown size={13} />
          </button>
          {menuOpen && (
            <div className="dropdown">
              <div className="dropdown-title">作品</div>
              <button className="dropdown-item" onClick={handleExportWav} disabled={Boolean(exporting)}>
                <span className="di-icon">🎧</span>
                <span>
                  <b>{exporting ?? '导出 WAV 音频'}</b>
                  <small>离线渲染，带混响与总线压缩</small>
                </span>
              </button>
              <button
                className="dropdown-item"
                onClick={() => {
                  setMenuOpen(false);
                  downloadMidi(store.state.project);
                  store.toast('已导出 MIDI，可放进任何 DAW', 'success');
                }}
              >
                <span className="di-icon">🎼</span>
                <span>
                  <b>导出 MIDI</b>
                  <small>多轨、含速度与调号</small>
                </span>
              </button>
              <button
                className="dropdown-item"
                onClick={() => {
                  setMenuOpen(false);
                  exportProjectFile(store.state.project);
                  store.toast('工程 JSON 已导出', 'success');
                }}
              >
                <span className="di-icon">
                  <Download size={16} />
                </span>
                <span>
                  <b>保存工程文件</b>
                  <small>可再次导入继续编辑</small>
                </span>
              </button>
              <div className="dropdown-sep" />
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
              <button
                className="dropdown-item"
                onClick={() => {
                  setMenuOpen(false);
                  fileRef.current?.click();
                }}
              >
                <span className="di-icon">
                  <Upload size={16} />
                </span>
                <span>
                  <b>导入工程</b>
                  <small>.musiccooker.json</small>
                </span>
              </button>
              <button className="dropdown-item" onClick={newProject}>
                <span className="di-icon">✧</span>
                <span>
                  <b>新建空白工程</b>
                  <small>从零开始，让 AI 或自己来</small>
                </span>
              </button>
              <button className="dropdown-item" onClick={loadDemo}>
                <span className="di-icon">
                  <Grid size={16} />
                </span>
                <span>
                  <b>载入示例工程</b>
                  <small>夜雨 Lo-fi · 6 轨</small>
                </span>
              </button>
            </div>
          )}
        </div>
        <button className="icon-btn" title="创建存档点（⌘S）" onClick={handleArchive}>
          <Save size={17} />
        </button>
        <button className="icon-btn" title="AI 设置" onClick={() => store.setUi({ settingsOpen: true })}>
          <Settings size={17} />
        </button>
        <button
          className={`ai-toggle ${ui.aiOpen ? 'active' : ''}`}
          title={ui.aiOpen ? '收起 AI 助手' : '打开 AI 助手'}
          onClick={() => store.setUi({ aiOpen: !ui.aiOpen })}
        >
          <Sparkles size={15} />
          <span>AI</span>
          {ui.aiOpen ? <X size={13} className="ai-close-icon" /> : null}
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          event.target.value = '';
          void handleImport(file);
        }}
      />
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
    </header>
  );
}
