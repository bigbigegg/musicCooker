import { useSyncExternalStore } from 'react';
import { projectBeats, type Project } from '../types';
import { loadAISettings } from '../ai/settings';
import type { AISettings } from '../ai/types';
import { createDemoProject } from '../lib/styles';
import { libraryStore } from './library';
import { ensureProjectShape } from '../lib/project';
import { locateAnyClip } from '../lib/edits';

export interface Toast {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  detail?: string;
  source?: 'local' | 'remote';
  error?: boolean;
  time: number;
}

export interface UiState {
  zoom: number;
  snap: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  metronome: boolean;
  showPianoRoll: boolean;
  aiOpen: boolean;
  settingsOpen: boolean;
  libraryOpen: boolean;
  targetMode: 'all' | 'range';
  targetStart: number;
  targetBars: number;
  aiBusy: boolean;
  messages: ChatMessage[];
  settings: AISettings;
  selectedTrackId: string | null;
  selectedClipId: string | null;
  audioInspectorClipId: string | null;
  toasts: Toast[];
  exporting: string | null;
  aiSteps: string | null;
}

export interface AppState {
  project: Project;
  past: Project[];
  future: Project[];
  ui: UiState;
}

type Listener = () => void;

const HISTORY_LIMIT = 60;

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export const isFirstRun = libraryStore.isFirstRun;
const startProject = libraryStore.getActiveProject() ?? createDemoProject();

function initialUi(project: Project): UiState {
  const beams = projectBeats(project);
  const firstClip = project.tracks[0]?.clips[0] ?? null;
  return {
    zoom: 36,
    snap: 0.25,
    loopEnabled: false,
    loopStart: 0,
    loopEnd: beams,
    metronome: false,
    showPianoRoll: false,
    aiOpen: true,
    settingsOpen: false,
    libraryOpen: false,
    targetMode: 'all',
    targetStart: 1,
    targetBars: 4,
    aiBusy: false,
    messages: [
      {
        id: makeId('msg'),
        role: 'assistant',
        text: isFirstRun
          ? '欢迎来到 MusicCooker 🍳 我准备了一段「夜雨 Lo-fi」示例，点上面的播放键就能试听。\n\n告诉我你想要的感觉——风格、情绪、场景，或者“在第 5–8 小节加一段弦乐”，我会直接改给你听。'
          : `欢迎回来，继续做《${project.name}》吧。\n\n想改哪里？可以说“副歌再亮一点”“把鼓换成更轻的”或者“第 5 小节起换成 Am7 D7 Gmaj7 Cmaj7”。`,
        time: Date.now(),
      },
    ],
    settings: loadAISettings(),
    selectedTrackId: project.tracks[0]?.id ?? null,
    selectedClipId: firstClip?.id ?? null,
    audioInspectorClipId: null,
    toasts: [],
    exporting: null,
    aiSteps: null,
  };
}

export class MusicStore {
  state: AppState;
  private listeners = new Set<Listener>();
  private inTransaction = false;

  constructor(project: Project) {
    this.state = {
      project: ensureProjectShape(project),
      past: [],
      future: [],
      ui: initialUi(project),
    };
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): AppState => this.state;

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  setUi(patch: Partial<UiState>): void {
    this.state = { ...this.state, ui: { ...this.state.ui, ...patch } };
    this.emit();
  }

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

  setProject(project: Project, options: { history?: boolean; ui?: Partial<UiState> } = {}): void {
    const current = this.state;
    const shouldRecord = options.history !== false && !this.inTransaction;
    const past = shouldRecord ? [...current.past.slice(-(HISTORY_LIMIT - 1)), current.project] : current.past;
    const future = shouldRecord ? [] : current.future;
    const ui = this.normalizeUi({ ...current.ui, ...(options.ui ?? {}) }, project);
    this.state = {
      project: { ...project, updatedAt: Date.now() },
      past,
      future,
      ui,
    };
    this.emit();
  }

  beginHistory(): void {
    if (this.inTransaction) return;
    this.inTransaction = true;
    const current = this.state;
    this.state = {
      ...current,
      past: [...current.past.slice(-(HISTORY_LIMIT - 1)), current.project],
      future: [],
    };
    this.emit();
  }

  endHistory(): void {
    this.inTransaction = false;
  }

  undo(): void {
    if (this.inTransaction) this.inTransaction = false;
    const { past, future, project, ui } = this.state;
    if (past.length === 0) {
      this.toast('没有可以撤销的操作', 'info');
      return;
    }
    const previous = past[past.length - 1];
    this.state = {
      project: previous,
      past: past.slice(0, -1),
      future: [project, ...future].slice(0, HISTORY_LIMIT),
      ui: this.normalizeUi({ ...ui, showPianoRoll: ui.showPianoRoll }, previous),
    };
    this.emit();
    this.toast('已撤销', 'info');
  }

  redo(): void {
    if (this.inTransaction) return;
    const { past, future, project, ui } = this.state;
    if (future.length === 0) return;
    const next = future[0];
    this.state = {
      project: next,
      past: [...past, project].slice(-HISTORY_LIMIT),
      future: future.slice(1),
      ui: this.normalizeUi(ui, next),
    };
    this.emit();
  }

  select(trackId: string | null, clipId: string | null = null, openPianoRoll = false): void {
    this.setUi({
      selectedTrackId: trackId,
      selectedClipId: clipId,
      showPianoRoll: openPianoRoll && Boolean(clipId),
    });
  }

  openClip(trackId: string, clipId: string): void {
    this.setUi({
      selectedTrackId: trackId,
      selectedClipId: clipId,
      showPianoRoll: true,
      audioInspectorClipId: null,
    });
  }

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

  closePianoRoll(): void {
    this.setUi({ showPianoRoll: false });
  }

  toast(text: string, tone: Toast['tone'] = 'info'): void {
    const id = makeId('toast');
    const toasts = [...this.state.ui.toasts, { id, text, tone }].slice(-4);
    this.setUi({ toasts });
    window.setTimeout(() => {
      this.setUi({ toasts: this.state.ui.toasts.filter((toast) => toast.id !== id) });
    }, 4200);
  }

  dismissToast(id: string): void {
    this.setUi({ toasts: this.state.ui.toasts.filter((toast) => toast.id !== id) });
  }

  addMessage(message: Omit<ChatMessage, 'id' | 'time'>): string {
    const id = makeId('msg');
    this.setUi({ messages: [...this.state.ui.messages, { ...message, id, time: Date.now() }] });
    return id;
  }

  updateMessage(id: string, patch: Partial<ChatMessage>): void {
    this.setUi({
      messages: this.state.ui.messages.map((message) => (message.id === id ? { ...message, ...patch } : message)),
    });
  }

  clearMessages(): void {
    this.setUi({ messages: [] });
  }

  resetProject(project: Project): void {
    const base = initialUi(project);
    this.state = {
      project,
      past: [],
      future: [],
      ui: this.normalizeUi(
        {
          ...base,
          settings: this.state.ui.settings,
          aiOpen: this.state.ui.aiOpen,
          libraryOpen: this.state.ui.libraryOpen,
        },
        project,
      ),
    };
    this.emit();
  }
}

export const store = new MusicStore(startProject);

export function useStore(): AppState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

export function useUi(): UiState {
  return useStore().ui;
}

export function useProject(): Project {
  return useStore().project;
}
