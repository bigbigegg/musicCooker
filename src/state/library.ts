import { useSyncExternalStore } from 'react';
import type { Project } from '../types';
import { cloneProject, emptyProject, ensureProjectShape } from '../lib/project';
import { createDemoProject } from '../lib/styles';
import { uid } from '../lib/util';
import { loadProject } from './persistence';

const LIBRARY_KEY = 'musiccooker.library.v1';
const MAX_SNAPSHOTS = 6;

export interface Workspace {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectSnapshot {
  id: string;
  savedAt: number;
  project: Project;
}

export interface ProjectRecord {
  id: string;
  workspaceId: string;
  project: Project;
  snapshots: ProjectSnapshot[];
  createdAt: number;
  updatedAt: number;
}

export interface LibraryState {
  version: 1;
  workspaces: Workspace[];
  projects: ProjectRecord[];
  activeProjectId: string | null;
  activeWorkspaceId: string;
}

export interface SnapshotResult {
  ok: boolean;
  reason?: 'duplicate' | 'not-found' | 'storage';
  snapshot?: ProjectSnapshot;
}

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function projectSignature(project: Project): string {
  // 忽略时间戳，只比较实际内容，避免同一毫秒内编辑被误判为“没变化”
  return JSON.stringify({ ...project, createdAt: 0, updatedAt: 0 });
}

function makeWorkspace(name: string): Workspace {
  const now = Date.now();
  return { id: uid('ws'), name: name.trim().slice(0, 24) || '新工作区', createdAt: now, updatedAt: now };
}

function makeRecord(project: Project, workspaceId: string): ProjectRecord {
  const now = Date.now();
  return {
    id: project.id,
    workspaceId,
    project,
    snapshots: [],
    createdAt: project.createdAt || now,
    updatedAt: now,
  };
}

function projectLooksValid(value: unknown): value is Project {
  if (!value || typeof value !== 'object') return false;
  const project = value as Partial<Project>;
  return (
    (project.version === 1 || project.version === 2) &&
    typeof project.id === 'string' &&
    typeof project.name === 'string' &&
    Array.isArray(project.tracks) &&
    Array.isArray(project.chords) &&
    Array.isArray(project.timeSignature) &&
    typeof project.bpm === 'number' &&
    typeof project.bars === 'number'
  );
}

function normalizeSnapshot(value: unknown): ProjectSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<ProjectSnapshot>;
  if (!projectLooksValid(raw.project)) return null;
  try {
    return {
      id: typeof raw.id === 'string' ? raw.id : uid('snap'),
      savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : Date.now(),
      project: ensureProjectShape(cloneProject(raw.project)),
    };
  } catch {
    return null;
  }
}

function normalizeLibrary(raw: unknown): LibraryState | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<LibraryState>;
  if (value.version !== 1) return null;

  const workspaces: Workspace[] = (Array.isArray(value.workspaces) ? value.workspaces : [])
    .filter(
      (workspace): workspace is Workspace =>
        Boolean(workspace) &&
        typeof workspace === 'object' &&
        typeof (workspace as Workspace).id === 'string' &&
        typeof (workspace as Workspace).name === 'string',
    )
    .map((workspace) => ({
      id: workspace.id,
      name: workspace.name.slice(0, 24),
      createdAt: typeof workspace.createdAt === 'number' ? workspace.createdAt : Date.now(),
      updatedAt: typeof workspace.updatedAt === 'number' ? workspace.updatedAt : Date.now(),
    }));
  if (workspaces.length === 0) return null;

  const workspaceIds = new Set(workspaces.map((workspace) => workspace.id));
  const projects: ProjectRecord[] = [];
  const seenIds = new Set<string>();
  for (const rawRecord of Array.isArray(value.projects) ? value.projects : []) {
    if (!rawRecord || typeof rawRecord !== 'object') continue;
    const record = rawRecord as Partial<ProjectRecord>;
    if (!projectLooksValid(record.project)) continue;
    const project = (() => {
      try {
        return ensureProjectShape(cloneProject(record.project));
      } catch {
        return null;
      }
    })();
    if (!project || seenIds.has(project.id)) continue;
    seenIds.add(project.id);
    const workspaceId =
      typeof record.workspaceId === 'string' && workspaceIds.has(record.workspaceId)
        ? record.workspaceId
        : workspaces[0].id;
    projects.push({
      id: project.id,
      workspaceId,
      project,
      snapshots: (Array.isArray(record.snapshots) ? record.snapshots : [])
        .map(normalizeSnapshot)
        .filter((snapshot): snapshot is ProjectSnapshot => snapshot !== null)
        .slice(0, MAX_SNAPSHOTS),
      createdAt: typeof record.createdAt === 'number' ? record.createdAt : project.createdAt,
      updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : project.updatedAt,
    });
  }

  let activeWorkspaceId =
    typeof value.activeWorkspaceId === 'string' && workspaceIds.has(value.activeWorkspaceId)
      ? value.activeWorkspaceId
      : workspaces[0].id;
  let activeProjectId =
    typeof value.activeProjectId === 'string' && projects.some((record) => record.id === value.activeProjectId)
      ? value.activeProjectId
      : null;

  if (projects.length === 0) {
    const blank = emptyProject({ name: '未命名作品', bars: 16 });
    const record = makeRecord(blank, activeWorkspaceId);
    projects.push(record);
    activeProjectId = record.id;
  }
  if (!activeProjectId) {
    const fallback =
      [...projects].sort((a, b) => b.updatedAt - a.updatedAt).find((record) => record.workspaceId === activeWorkspaceId) ??
      [...projects].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    activeProjectId = fallback.id;
  }
  activeWorkspaceId = projects.find((record) => record.id === activeProjectId)?.workspaceId ?? activeWorkspaceId;

  return {
    version: 1,
    workspaces,
    projects,
    activeProjectId,
    activeWorkspaceId,
  };
}

/** 读取本地作品库；没有则迁移旧版单工程存档，再没有就创建示例工程。 */
export function buildInitialLibraryState(): { state: LibraryState; isFirstRun: boolean } {
  const store = storage();
  const raw = store?.getItem(LIBRARY_KEY);
  if (raw) {
    try {
      const normalized = normalizeLibrary(JSON.parse(raw));
      if (normalized) return { state: normalized, isFirstRun: false };
    } catch {
      /* 损坏则走迁移 */
    }
  }

  const legacy = (() => {
    try {
      return loadProject();
    } catch {
      return null;
    }
  })();
  const workspace = makeWorkspace('我的工作区');
  const project = legacy ?? createDemoProject();
  const record = makeRecord(project, workspace.id);
  return {
    state: {
      version: 1,
      workspaces: [workspace],
      projects: [record],
      activeProjectId: record.id,
      activeWorkspaceId: workspace.id,
    },
    isFirstRun: legacy === null,
  };
}

export class LibraryStore {
  state: LibraryState;
  isFirstRun: boolean;
  private listeners = new Set<() => void>();

  constructor() {
    const initial = buildInitialLibraryState();
    this.state = initial.state;
    this.isFirstRun = initial.isFirstRun;
    this.persist();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): LibraryState => this.state;

  getActiveProject(): Project | null {
    const record = this.state.projects.find((item) => item.id === this.state.activeProjectId);
    return record?.project ?? null;
  }

  getActiveRecord(): ProjectRecord | null {
    return this.state.projects.find((item) => item.id === this.state.activeProjectId) ?? null;
  }

  getRecord(projectId: string): ProjectRecord | undefined {
    return this.state.projects.find((record) => record.id === projectId);
  }

  getWorkspace(workspaceId: string): Workspace | undefined {
    return this.state.workspaces.find((workspace) => workspace.id === workspaceId);
  }

  projectsInWorkspace(workspaceId: string): ProjectRecord[] {
    return this.state.projects
      .filter((record) => record.workspaceId === workspaceId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  persist(): boolean {
    const store = storage();
    if (!store) return false;
    try {
      store.setItem(LIBRARY_KEY, JSON.stringify(this.state));
      return true;
    } catch (error) {
      console.warn('[MusicCooker] 作品库写入失败（可能是本地存储空间不足）', error);
      return false;
    }
  }

  private commit(next: LibraryState): boolean {
    this.state = next;
    const ok = this.persist();
    for (const listener of this.listeners) listener();
    return ok;
  }

  setActiveWorkspace(workspaceId: string): void {
    if (!this.getWorkspace(workspaceId)) return;
    this.commit({ ...this.state, activeWorkspaceId: workspaceId });
  }

  saveProject(project: Project): boolean {
    const shaped = ensureProjectShape(project);
    const now = Date.now();
    const existing = this.state.projects.find((record) => record.id === shaped.id);
    const currentWorkspaceId =
      this.state.projects.find((record) => record.id === this.state.activeProjectId)?.workspaceId ??
      this.state.activeWorkspaceId;
    const workspaceId = existing?.workspaceId ?? currentWorkspaceId;
    const projects = existing
      ? this.state.projects.map((record) =>
          record.id === shaped.id ? { ...record, project: shaped, updatedAt: now } : record,
        )
      : [...this.state.projects, makeRecord(shaped, workspaceId)];
    return this.commit({
      ...this.state,
      projects,
      activeProjectId: shaped.id,
      activeWorkspaceId: workspaceId,
    });
  }

  createWorkspace(name: string): Workspace {
    const workspace = makeWorkspace(name);
    this.commit({
      ...this.state,
      workspaces: [...this.state.workspaces, workspace],
      activeWorkspaceId: workspace.id,
    });
    return workspace;
  }

  renameWorkspace(workspaceId: string, name: string): void {
    const trimmed = name.trim().slice(0, 24);
    if (!trimmed) return;
    this.commit({
      ...this.state,
      workspaces: this.state.workspaces.map((workspace) =>
        workspace.id === workspaceId ? { ...workspace, name: trimmed, updatedAt: Date.now() } : workspace,
      ),
    });
  }

  deleteWorkspace(workspaceId: string): { nextProject: Project | null; nextWorkspaceId: string } | null {
    if (this.state.workspaces.length <= 1) return null;
    const workspace = this.getWorkspace(workspaceId);
    if (!workspace) return null;
    const workspaces = this.state.workspaces.filter((item) => item.id !== workspaceId);
    let projects = this.state.projects.filter((record) => record.workspaceId !== workspaceId);
    try {
      if (projects.length === 0) {
        const blank = emptyProject({ name: '未命名作品', bars: 16 });
        projects = [makeRecord(blank, workspaces[0].id)];
      }
      const sorted = [...projects].sort((a, b) => b.updatedAt - a.updatedAt);
      const fallback =
        sorted.find((record) => record.workspaceId === workspaces[0].id) ?? sorted[0];
      const activeProjectId =
        this.state.activeProjectId && projects.some((record) => record.id === this.state.activeProjectId)
          ? this.state.activeProjectId
          : fallback.id;
      const activeWorkspaceId =
        workspaces.find((item) => item.id === this.state.activeWorkspaceId)?.id ?? workspaces[0].id;
      const nextWorkspaceId =
        this.state.activeWorkspaceId === workspaceId ? workspaces[0].id : activeWorkspaceId;
      this.commit({
        ...this.state,
        workspaces,
        projects,
        activeProjectId,
        activeWorkspaceId: nextWorkspaceId,
      });
      return {
        nextProject: this.getRecord(activeProjectId)?.project ?? null,
        nextWorkspaceId,
      };
    } catch {
      return null;
    }
  }

  createProject(project: Project, workspaceId?: string): Project {
    const workspace = this.getWorkspace(workspaceId ?? this.state.activeWorkspaceId) ?? this.state.workspaces[0];
    const shaped = ensureProjectShape(project);
    const finalProject = this.state.projects.some((record) => record.id === shaped.id)
      ? { ...shaped, id: uid('song') }
      : shaped;
    const record = makeRecord(finalProject, workspace.id);
    this.commit({
      ...this.state,
      projects: [...this.state.projects, record],
      activeProjectId: record.id,
      activeWorkspaceId: workspace.id,
    });
    return finalProject;
  }

  importProject(project: Project, workspaceId?: string): Project {
    return this.createProject(project, workspaceId);
  }

  duplicateProject(projectId: string): ProjectRecord | null {
    const record = this.getRecord(projectId);
    if (!record) return null;
    const copy = cloneProject(record.project);
    copy.id = uid('song');
    copy.name = `${record.project.name} 副本`.slice(0, 40);
    copy.createdAt = Date.now();
    copy.updatedAt = Date.now();
    const next = makeRecord(copy, record.workspaceId);
    this.commit({ ...this.state, projects: [...this.state.projects, next] });
    return next;
  }

  renameProject(projectId: string, name: string): void {
    const trimmed = name.trim().slice(0, 40);
    if (!trimmed) return;
    const now = Date.now();
    this.commit({
      ...this.state,
      projects: this.state.projects.map((record) =>
        record.id === projectId
          ? { ...record, project: { ...record.project, name: trimmed, updatedAt: now }, updatedAt: now }
          : record,
      ),
    });
  }

  deleteProject(projectId: string): { activeDeleted: boolean; nextProject: Project | null } {
    const record = this.getRecord(projectId);
    if (!record) return { activeDeleted: false, nextProject: null };
    const activeDeleted = this.state.activeProjectId === projectId;
    let projects = this.state.projects.filter((item) => item.id !== projectId);
    if (projects.length === 0) {
      const blank = emptyProject({ name: '未命名作品', bars: 16 });
      projects = [makeRecord(blank, this.state.activeWorkspaceId)];
    }
    let activeProjectId: string = this.state.activeProjectId ?? projects[0].id;
    if (activeDeleted || !projects.some((item) => item.id === activeProjectId)) {
      const sorted = [...projects].sort((a, b) => b.updatedAt - a.updatedAt);
      const fallback =
        sorted.find((item) => item.workspaceId === record.workspaceId) ?? sorted[0];
      activeProjectId = fallback.id;
    }
    const activeWorkspaceId = projects.find((item) => item.id === activeProjectId)?.workspaceId ?? this.state.activeWorkspaceId;
    this.commit({ ...this.state, projects, activeProjectId, activeWorkspaceId });
    return { activeDeleted, nextProject: activeDeleted ? this.getRecord(activeProjectId)?.project ?? null : null };
  }

  setActiveProject(projectId: string): Project | null {
    const record = this.getRecord(projectId);
    if (!record) return null;
    this.commit({
      ...this.state,
      activeProjectId: record.id,
      activeWorkspaceId: record.workspaceId,
    });
    return record.project;
  }

  addSnapshot(projectId: string, project: Project): SnapshotResult {
    const record = this.getRecord(projectId);
    if (!record) return { ok: false, reason: 'not-found' };
    const shaped = ensureProjectShape(project);
    const last = record.snapshots[0];
    if (last && projectSignature(last.project) === projectSignature(shaped)) {
      return { ok: false, reason: 'duplicate' };
    }
    const snapshot: ProjectSnapshot = {
      id: uid('snap'),
      savedAt: Date.now(),
      project: cloneProject(shaped),
    };
    const snapshots = [snapshot, ...record.snapshots].slice(0, MAX_SNAPSHOTS);
    const ok = this.commit({
      ...this.state,
      projects: this.state.projects.map((item) =>
        item.id === projectId
          ? { ...item, project: shaped, snapshots, updatedAt: Date.now() }
          : item,
      ),
    });
    return ok ? { ok: true, snapshot } : { ok: false, reason: 'storage', snapshot };
  }

  restoreSnapshot(projectId: string, snapshotId: string): { project: Project | null; ok: boolean } {
    const record = this.getRecord(projectId);
    if (!record) return { project: null, ok: false };
    const snapshot = record.snapshots.find((item) => item.id === snapshotId);
    if (!snapshot) return { project: null, ok: false };
    const now = Date.now();
    // 回滚前自动给当前版本留一个存档，避免误操作；与最新存档相同时不重复添加
    const latest = record.snapshots[0];
    const needsSafety = !latest || projectSignature(latest.project) !== projectSignature(record.project);
    const safety: ProjectSnapshot = {
      id: uid('snap'),
      savedAt: now,
      project: cloneProject(record.project),
    };
    const restored = ensureProjectShape(cloneProject(snapshot.project));
    restored.updatedAt = now;
    const snapshots = (needsSafety ? [safety, ...record.snapshots] : record.snapshots).slice(0, MAX_SNAPSHOTS);
    const ok = this.commit({
      ...this.state,
      projects: this.state.projects.map((item) =>
        item.id === projectId
          ? { ...item, project: restored, snapshots, updatedAt: now }
          : item,
      ),
      activeProjectId: projectId,
      activeWorkspaceId: record.workspaceId,
    });
    return { project: restored, ok };
  }

  deleteSnapshot(projectId: string, snapshotId: string): void {
    this.commit({
      ...this.state,
      projects: this.state.projects.map((record) =>
        record.id === projectId
          ? { ...record, snapshots: record.snapshots.filter((snapshot) => snapshot.id !== snapshotId) }
          : record,
      ),
    });
  }

  storageSizeBytes(): number {
    try {
      return new Blob([JSON.stringify(this.state)]).size;
    } catch {
      return 0;
    }
  }
}

export const libraryStore = new LibraryStore();

export function useLibrary(): LibraryState {
  return useSyncExternalStore(libraryStore.subscribe, libraryStore.getSnapshot, libraryStore.getSnapshot);
}

export { LIBRARY_KEY, MAX_SNAPSHOTS };
