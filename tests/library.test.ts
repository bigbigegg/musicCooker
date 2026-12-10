import { beforeEach, describe, expect, it, vi } from 'vitest';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();

  get length(): number {
    return this.data.size;
  }

  clear(): void {
    this.data.clear();
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

const memory = new MemoryStorage();
vi.stubGlobal('localStorage', memory);

const { LibraryStore, buildInitialLibraryState, LIBRARY_KEY } = await import('../src/state/library');
const { emptyProject } = await import('../src/lib/project');

describe('作品库与工作区', () => {
  beforeEach(() => {
    memory.clear();
  });

  it('首次使用会生成示例工程和默认工作区', () => {
    const initial = buildInitialLibraryState();
    expect(initial.isFirstRun).toBe(true);
    expect(initial.state.workspaces).toHaveLength(1);
    expect(initial.state.workspaces[0].name).toBe('我的工作区');
    expect(initial.state.projects).toHaveLength(1);
    expect(initial.state.activeProjectId).toBe(initial.state.projects[0].id);
    expect(initial.state.projects[0].project.tracks.length).toBeGreaterThan(0);
  });

  it('迁移旧版单工程存档', () => {
    const legacy = {
      ...emptyProject({ name: '旧版工程', bars: 12 }),
      version: 1,
    };
    delete (legacy as { audioTracks?: unknown }).audioTracks;
    memory.setItem('musiccooker.project.v1', JSON.stringify(legacy));
    const initial = buildInitialLibraryState();
    expect(initial.isFirstRun).toBe(false);
    expect(initial.state.projects[0].project.name).toBe('旧版工程');
    expect(initial.state.projects[0].project.audioTracks).toEqual([]);
    expect(initial.state.workspaces[0].name).toBe('我的工作区');
  });

  it('自动保存会更新作品并持久化', () => {
    const library = new LibraryStore();
    const project = library.getActiveProject();
    expect(project).not.toBeNull();
    library.saveProject({ ...project!, name: '新名字', bpm: 101 });

    const stored = JSON.parse(memory.getItem(LIBRARY_KEY)!);
    const active = stored.projects.find((item: { id: string }) => item.id === stored.activeProjectId);
    expect(active.project.name).toBe('新名字');
    expect(active.project.bpm).toBe(101);

    const reloaded = new LibraryStore();
    expect(reloaded.getActiveProject()?.name).toBe('新名字');
  });

  it('工作区创建、作品归档与删除', () => {
    const library = new LibraryStore();
    const workspace = library.createWorkspace('广告配乐');
    expect(library.state.workspaces).toHaveLength(2);
    expect(library.state.activeWorkspaceId).toBe(workspace.id);

    const project = emptyProject({ name: '广告 30s', bars: 8 });
    const created = library.createProject(project, workspace.id);
    expect(library.state.activeProjectId).toBe(created.id);
    expect(library.projectsInWorkspace(workspace.id)).toHaveLength(1);

    const deleted = library.deleteWorkspace(workspace.id);
    expect(deleted).not.toBeNull();
    expect(library.state.workspaces).toHaveLength(1);
    expect(library.state.projects.some((record) => record.workspaceId === workspace.id)).toBe(false);
    expect(deleted?.nextProject).not.toBeNull();
  });

  it('存档点可创建、去重、回滚，最多保留 6 个', () => {
    const library = new LibraryStore();
    const project = library.getActiveProject()!;
    expect(library.addSnapshot(project.id, project).ok).toBe(true);
    expect(library.addSnapshot(project.id, project).reason).toBe('duplicate');

    const changed = { ...project, bpm: 95, updatedAt: Date.now() };
    library.saveProject(changed);
    expect(library.addSnapshot(project.id, changed).ok).toBe(true);
    expect(library.getRecord(project.id)?.snapshots).toHaveLength(2);

    const target = library.getRecord(project.id)!.snapshots[1];
    const restored = library.restoreSnapshot(project.id, target.id);
    expect(restored.ok).toBe(true);
    expect(restored.project?.bpm).toBe(project.bpm);

    for (let index = 0; index < 8; index += 1) {
      const next = { ...restored.project!, bpm: 70 + index, updatedAt: Date.now() + index + 1 };
      library.saveProject(next);
      library.addSnapshot(project.id, next);
    }
    expect(library.getRecord(project.id)!.snapshots.length).toBeLessThanOrEqual(6);
  });

  it('作品可复制、重命名、删除，删除当前作品会回退到另一首', () => {
    const library = new LibraryStore();
    const first = library.getActiveProject()!;
    const copy = library.duplicateProject(first.id);
    expect(copy).not.toBeNull();
    expect(library.state.projects).toHaveLength(2);

    library.renameProject(copy!.id, '副本改名');
    expect(library.getRecord(copy!.id)?.project.name).toBe('副本改名');

    const second = emptyProject({ name: '第二首' });
    const added = library.createProject(second);
    const result = library.deleteProject(added.id);
    expect(result.activeDeleted).toBe(true);
    expect(result.nextProject).not.toBeNull();
    expect(library.state.projects.some((record) => record.id === added.id)).toBe(false);
  });
});
