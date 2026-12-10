import { useCallback, useEffect, useRef, useState } from 'react';
import { store, useStore, isFirstRun } from './state/store';
import { playbackEngine } from './audio/engine';
import { locateAnyClip, removeAnyClip } from './lib/edits';
import { projectBeats } from './types';
import { libraryStore } from './state/library';
import { archiveCurrentProject, notifyArchiveResult, openLibrary } from './state/actions';
import TopBar from './components/TopBar';
import Arrangement from './components/Arrangement';
import AIPanel from './components/AIPanel';
import PianoRoll from './components/PianoRoll';
import AudioInspector from './components/AudioInspector';
import SettingsModal from './components/SettingsModal';
import LibraryModal from './components/LibraryModal';
import Toasts from './components/Toasts';

export default function App() {
  const { project, ui } = useStore();
  const [isPlaying, setIsPlaying] = useState(false);
  const saveFailedRef = useRef(false);

  const togglePlay = useCallback(() => {
    playbackEngine.unlock();
    if (playbackEngine.isPlaying) playbackEngine.pause();
    else playbackEngine.start();
  }, []);

  useEffect(() => {
    playbackEngine.onPlayStateChange = setIsPlaying;
    playbackEngine.onEnded = () => {
      setIsPlaying(false);
      playbackEngine.seek(0);
    };
    return () => {
      playbackEngine.onPlayStateChange = null;
      playbackEngine.onEnded = null;
    };
  }, []);

  useEffect(() => {
    playbackEngine.setProject(project);
  }, [project]);

  useEffect(() => {
    playbackEngine.setLoop(
      ui.loopEnabled
        ? { start: ui.loopStart, end: Math.max(ui.loopStart + 0.5, ui.loopEnd) }
        : null,
    );
  }, [ui.loopEnabled, ui.loopStart, ui.loopEnd]);

  useEffect(() => {
    playbackEngine.setMetronome(ui.metronome);
  }, [ui.metronome]);

  useEffect(() => {
    const end = projectBeats(project);
    if (ui.loopEnd > end + 1e-6 || ui.loopEnd <= ui.loopStart || ui.loopStart >= end) {
      store.setUi({ loopStart: 0, loopEnd: end });
    }
  }, [project.bars, project.timeSignature, ui.loopEnd, ui.loopStart]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const ok = libraryStore.saveProject(project);
      if (!ok && !saveFailedRef.current) {
        saveFailedRef.current = true;
        store.toast('本地存储空间不足，工程可能没有写入作品库，请尽快导出工程文件备份', 'error');
      }
      if (ok) saveFailedRef.current = false;
    }, 700);
    return () => window.clearTimeout(timer);
  }, [project]);

  useEffect(() => {
    const persist = () => libraryStore.saveProject(store.state.project);
    window.addEventListener('beforeunload', persist);
    return () => window.removeEventListener('beforeunload', persist);
  }, []);

  useEffect(() => {
    if (!isFirstRun) return;
    const timer = window.setTimeout(() => {
      store.toast('示例工程「夜雨 Lo-fi」已就绪，按空格试听', 'info');
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        Boolean(target) &&
        (/INPUT|TEXTAREA|SELECT/.test(target!.tagName) || target!.isContentEditable || target!.getAttribute('role') === 'textbox');

      if (event.defaultPrevented) return;
      if (event.key === 'Escape' && typing) return;
      if (typing && (event.metaKey || event.ctrlKey) && /^[zy]$/i.test(event.key)) return;

      if (event.key === 'Escape') {
        if (store.state.ui.libraryOpen) {
          store.setUi({ libraryOpen: false });
          return;
        }
        if (store.state.ui.settingsOpen) {
          store.setUi({ settingsOpen: false });
          return;
        }
        if (store.state.ui.audioInspectorClipId) {
          store.closeAudioInspector();
          return;
        }
        if (store.state.ui.showPianoRoll) {
          store.closePianoRoll();
          return;
        }
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        openLibrary();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        store.redo();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        notifyArchiveResult(archiveCurrentProject());
        return;
      }
      if (event.code === 'Space' && !typing && !store.state.ui.libraryOpen && !store.state.ui.settingsOpen) {
        event.preventDefault();
        togglePlay();
        return;
      }
      if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        !typing &&
        !store.state.ui.showPianoRoll &&
        !store.state.ui.libraryOpen &&
        !store.state.ui.settingsOpen
      ) {
        const clipId = store.state.ui.selectedClipId;
        if (!clipId) return;
        const located = locateAnyClip(store.state.project, clipId);
        if (!located) return;
        event.preventDefault();
        store.setProject(removeAnyClip(store.state.project, clipId), {
          history: true,
          ui: { selectedClipId: null, showPianoRoll: false, audioInspectorClipId: null },
        });
        store.toast('片段已删除，可以撤销', 'info');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay]);

  return (
    <div className={`app ${ui.aiOpen ? 'ai-open' : ''} ${ui.showPianoRoll ? 'roll-open' : ''}`}>
      <TopBar isPlaying={isPlaying} onTogglePlay={togglePlay} />
      <main className="workspace">
        <div className="editor-column">
          <Arrangement />
          {ui.showPianoRoll && <PianoRoll />}
          {ui.audioInspectorClipId && <AudioInspector />}
        </div>
        {ui.aiOpen && <AIPanel />}
      </main>
      {ui.settingsOpen && <SettingsModal />}
      {ui.libraryOpen && <LibraryModal />}
      {ui.aiOpen && <button className="ai-backdrop" aria-label="收起 AI 助手" onClick={() => store.setUi({ aiOpen: false })} />}
      <Toasts />
    </div>
  );
}
