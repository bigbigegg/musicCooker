import { useEffect, useMemo, useRef, useState } from 'react';
import { beatsPerBar, type Project } from '../types';
import {
  libraryStore,
  useLibrary,
  type ProjectRecord,
  type ProjectSnapshot,
} from '../state/library';
import { store } from '../state/store';
import { archiveCurrentProject, notifyArchiveResult, openProjectFromLibrary } from '../state/actions';
import { cloneProject, emptyProject } from '../lib/project';
import { playbackEngine } from '../audio/engine';
import { importProjectFile } from '../state/persistence';
import {
  ArrowLeft,
  Check,
  Duplicate,
  Folder,
  History,
  Music,
  Pencil,
  Plus,
  Save,
  Search,
  Trash,
  Upload,
  X,
} from './Icons';

function relativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return new Date(timestamp).toLocaleDateString('zh-CN');
}

function noteCount(project: Project): number {
  return project.tracks.reduce(
    (sum, track) => sum + track.clips.reduce((clipSum, clip) => clipSum + clip.notes.length, 0),
    0,
  );
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function ProjectPreview({ project }: { project: Project }) {
  const totalBeats = Math.max(1, project.bars * beatsPerBar(project.timeSignature));
  const barLines = Math.max(1, Math.min(project.bars, 16));
  const tracks = project.tracks.slice(0, 6);
  const rowHeight = 40 / Math.max(1, tracks.length);
  return (
    <div className="project-preview">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <rect x="0" y="0" width="100" height="40" fill="rgba(8,8,14,0.55)" rx="1.5" />
        {Array.from({ length: barLines }, (_, index) => (
          <line
            key={index}
            x1={(index / barLines) * 100}
            x2={(index / barLines) * 100}
            y1="0"
            y2="40"
            stroke="rgba(255,255,255,0.055)"
            strokeWidth="0.12"
          />
        ))}
        {tracks.map((track, trackIndex) => {
          const top = trackIndex * rowHeight;
          return (
            <g key={track.id}>
              <rect x="0" y={top + 0.6} width="100" height={rowHeight - 1.2} fill="rgba(255,255,255,0.018)" />
              {track.clips.map((clip) => {
                const x = (clip.start / totalBeats) * 100;
                const width = Math.max(0.55, (clip.length / totalBeats) * 100);
                return (
                  <g key={clip.id}>
                    <rect
                      x={x}
                      y={top + 1.5}
                      width={width}
                      height={rowHeight - 3}
                      rx="0.5"
                      fill={track.color}
                      opacity="0.16"
                    />
                    {clip.notes.slice(0, 26).map((note) => {
                      const absolute = clip.start + note.start;
                      const nx = (absolute / totalBeats) * 100;
                      const pitchNormalized = Math.max(0, Math.min(1, (note.pitch - 40) / 52));
                      const ny = top + 1.6 + (1 - pitchNormalized) * (rowHeight - 3.2);
                      return (
                        <rect
                          key={note.id}
                          x={nx}
                          y={ny}
                          width={Math.max(0.18, (note.duration / totalBeats) * 100)}
                          height={0.55}
                          fill={track.color}
                          opacity="0.92"
                        />
                      );
                    })}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      {project.tracks.length + project.audioTracks.length === 0 && (
        <span className="preview-empty">空白作品</span>
      )}
    </div>
  );
}

interface ProjectCardProps {
  record: ProjectRecord;
  active: boolean;
  editing: boolean;
  onOpen: () => void;
  onHistory: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onStartRename: () => void;
  onRename: (name: string) => void;
  onCancelRename: () => void;
}

function ProjectCard({
  record,
  active,
  editing,
  onOpen,
  onHistory,
  onDuplicate,
  onDelete,
  onStartRename,
  onRename,
  onCancelRename,
}: ProjectCardProps) {
  const [draft, setDraft] = useState(record.project.name);
  useEffect(() => setDraft(record.project.name), [record.project.name, editing]);
  const commit = () => {
    if (draft.trim()) onRename(draft.trim());
    else onCancelRename();
  };
  return (
    <article className={`project-card ${active ? 'is-active' : ''}`} onClick={onOpen}>
      <ProjectPreview project={record.project} />
      <div className="project-card-body">
        <div className="project-card-head">
          {editing ? (
            <input
              className="project-name-input"
              value={draft}
              autoFocus
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commit();
                if (event.key === 'Escape') onCancelRename();
              }}
            />
          ) : (
            <h3 className="project-name" title={record.project.name}>
              {record.project.name}
            </h3>
          )}
          {active && <span className="project-badge">当前打开</span>}
          {!editing && (
            <button
              className="project-icon-btn"
              title="重命名"
              onClick={(event) => {
                event.stopPropagation();
                onStartRename();
              }}
            >
              <Pencil size={12} />
            </button>
          )}
        </div>
        <div className="project-meta">
          <span>{record.project.bpm} BPM</span>
          <span>
            {record.project.keyRoot} {record.project.keyMode === 'major' ? '大调' : '小调'}
          </span>
          <span>{record.project.bars} 小节</span>
          <span>{record.project.tracks.length + record.project.audioTracks.length} 轨</span>
        </div>
        <div className="project-foot">
          <span className="project-time">{relativeTime(record.updatedAt)}更新</span>
          <button
            className="project-action"
            title="查看存档历史"
            onClick={(event) => {
              event.stopPropagation();
              onHistory();
            }}
          >
            <History size={12} />
            {record.snapshots.length > 0 ? `${record.snapshots.length} 存档` : '存档'}
          </button>
          <button
            className="project-action"
            title="另存为副本"
            onClick={(event) => {
              event.stopPropagation();
              onDuplicate();
            }}
          >
            <Duplicate size={12} />
            复制
          </button>
          <button
            className="project-action danger"
            title="删除作品"
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
          >
            <Trash size={12} />
          </button>
        </div>
      </div>
    </article>
  );
}

function SnapshotRow({
  snapshot,
  latest,
  onRestore,
  onDelete,
}: {
  snapshot: ProjectSnapshot;
  latest: boolean;
  onRestore: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="snapshot-row">
      <div className="snapshot-dot" />
      <div className="snapshot-info">
        <div className="snapshot-title">
          {new Date(snapshot.savedAt).toLocaleString('zh-CN', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          })}
          {latest && <span className="snapshot-latest">最新</span>}
        </div>
        <div className="snapshot-meta">
          {snapshot.project.bpm} BPM · {snapshot.project.bars} 小节 · {noteCount(snapshot.project)} 个音符 ·{' '}
          {snapshot.project.tracks.length + snapshot.project.audioTracks.length} 轨
        </div>
      </div>
      <button className="snapshot-restore" onClick={onRestore}>
        回滚到此版本
      </button>
      <button className="project-icon-btn" title="删除存档点" onClick={onDelete}>
        <Trash size={12} />
      </button>
    </div>
  );
}

export default function LibraryModal() {
  const library = useLibrary();
  const { project } = store.state;
  const activeRecord = library.projects.find((record) => record.id === library.activeProjectId) ?? null;
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>(
    () => libraryStore.getActiveRecord()?.workspaceId ?? library.activeWorkspaceId,
  );
  const [search, setSearch] = useState('');
  const [historyProjectId, setHistoryProjectId] = useState<string | null>(null);
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [workspaceDraft, setWorkspaceDraft] = useState('');
  const [editingWorkspace, setEditingWorkspace] = useState<{ id: string; name: string } | null>(null);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    libraryStore.saveProject(project);
    // 只在打开作品库时同步一次当前工程
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!library.workspaces.some((workspace) => workspace.id === selectedWorkspaceId)) {
      setSelectedWorkspaceId(library.workspaces[0]?.id ?? library.activeWorkspaceId);
    }
  }, [library.workspaces, library.activeWorkspaceId, selectedWorkspaceId]);

  const workspace = library.workspaces.find((item) => item.id === selectedWorkspaceId) ?? library.workspaces[0];
  const workspaceProjects = useMemo(
    () =>
      library.projects
        .filter((record) => record.workspaceId === workspace.id)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [library.projects, workspace.id],
  );
  const filteredProjects = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return workspaceProjects;
    return workspaceProjects.filter((record) => record.project.name.toLowerCase().includes(keyword));
  }, [workspaceProjects, search]);

  const historyRecord = historyProjectId
    ? library.projects.find((record) => record.id === historyProjectId) ?? null
    : null;

  const close = () => store.setUi({ libraryOpen: false });

  const selectWorkspace = (workspaceId: string) => {
    setSelectedWorkspaceId(workspaceId);
    libraryStore.setActiveWorkspace(workspaceId);
    setHistoryProjectId(null);
    setSearch('');
  };

  const submitWorkspace = () => {
    const name = workspaceDraft.trim();
    if (!name) {
      setCreatingWorkspace(false);
      return;
    }
    const created = libraryStore.createWorkspace(name);
    setSelectedWorkspaceId(created.id);
    setWorkspaceDraft('');
    setCreatingWorkspace(false);
    store.toast(`已创建工作区「${created.name}」`, 'success');
  };

  const commitWorkspaceRename = () => {
    if (!editingWorkspace) return;
    libraryStore.renameWorkspace(editingWorkspace.id, editingWorkspace.name);
    setEditingWorkspace(null);
  };

  const deleteWorkspace = (workspaceId: string) => {
    if (library.workspaces.length <= 1) {
      store.toast('至少保留一个工作区', 'info');
      return;
    }
    const target = library.workspaces.find((item) => item.id === workspaceId);
    if (!target) return;
    const count = library.projects.filter((record) => record.workspaceId === workspaceId).length;
    if (!window.confirm(`删除工作区「${target.name}」会同时删除其中 ${count} 个作品，确定吗？`)) return;
    const activeWasHere = activeRecord?.workspaceId === workspaceId;
    const result = libraryStore.deleteWorkspace(workspaceId);
    if (!result) {
      store.toast('删除工作区失败', 'error');
      return;
    }
    setSelectedWorkspaceId(result.nextWorkspaceId);
    setHistoryProjectId(null);
    if (activeWasHere && result.nextProject) {
      playbackEngine.pause();
      store.resetProject(cloneProject(result.nextProject));
    }
    store.toast(`已删除工作区「${target.name}」`, 'info');
  };

  const createProject = () => {
    const base = store.state.project;
    const project = emptyProject({
      name: `未命名作品 ${workspaceProjects.length + 1}`,
      bpm: base.bpm,
      keyRoot: base.keyRoot,
      keyMode: base.keyMode,
      bars: 16,
    });
    const added = libraryStore.createProject(project, workspace.id);
    playbackEngine.pause();
    store.resetProject(added);
    store.setUi({ libraryOpen: false });
    store.toast(`已在「${workspace.name}」创建新作品`, 'success');
  };

  const openProject = (record: ProjectRecord) => {
    if (openProjectFromLibrary(record.id)) {
      store.toast(`已打开《${record.project.name}》`, 'success');
    }
  };

  const duplicateProject = (record: ProjectRecord) => {
    const copy = libraryStore.duplicateProject(record.id);
    if (copy) store.toast(`已创建副本《${copy.project.name}》`, 'success');
  };

  const deleteProject = (record: ProjectRecord) => {
    if (!window.confirm(`确定删除《${record.project.name}》吗？可以提前在存档历史里创建快照。`)) return;
    const activeBefore = library.activeProjectId === record.id;
    const result = libraryStore.deleteProject(record.id);
    if (historyProjectId === record.id) setHistoryProjectId(null);
    if (activeBefore && result.nextProject) {
      playbackEngine.pause();
      store.resetProject(cloneProject(result.nextProject));
    }
    store.toast(`已删除《${record.project.name}》`, 'info');
  };

  const renameProject = (record: ProjectRecord, name: string) => {
    libraryStore.renameProject(record.id, name);
    if (library.activeProjectId === record.id) {
      store.setProject({ ...store.state.project, name }, { history: false });
    }
    setEditingProjectId(null);
  };

  const handleImport = async (file: File | null) => {
    if (!file) return;
    try {
      const imported = await importProjectFile(file);
      const added = libraryStore.importProject(imported, workspace.id);
      playbackEngine.pause();
      store.resetProject(added);
      store.setUi({ libraryOpen: false });
      store.toast(`已导入《${added.name}》到「${workspace.name}」`, 'success');
    } catch (error) {
      store.toast(`导入失败：${(error as Error).message}`, 'error');
    }
  };

  const archiveInHistory = () => {
    if (!historyRecord || historyRecord.id !== library.activeProjectId) return;
    notifyArchiveResult(archiveCurrentProject());
  };

  const restoreSnapshot = (record: ProjectRecord, snapshot: ProjectSnapshot) => {
    if (!window.confirm('回滚会覆盖当前版本（系统会先自动保留一个当前版本快照），继续吗？')) return;
    if (record.id === library.activeProjectId) {
      libraryStore.saveProject(store.state.project);
    }
    const result = libraryStore.restoreSnapshot(record.id, snapshot.id);
    if (!result.project) {
      store.toast('回滚失败，存档点可能已被删除', 'error');
      return;
    }
    if (record.id === library.activeProjectId) {
      playbackEngine.pause();
      store.resetProject(cloneProject(result.project));
    }
    store.toast('已回滚到存档点，当前版本也已自动备份', 'success');
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="modal library-modal" role="dialog" aria-modal="true" aria-label="作品库">
        <header className="modal-head library-head">
          <div>
            <h2>作品库</h2>
            <p>用工作区整理作品；工程持续自动保存，重要节点可创建存档点随时回滚。</p>
          </div>
          <button className="icon-btn" title="关闭（Esc）" onClick={close}>
            <X size={17} />
          </button>
        </header>

        <div className="library-body">
          <aside className="library-side">
            <div className="ws-head">
              <span className="eyebrow">工作区</span>
              <button className="icon-btn small" title="新建工作区" onClick={() => setCreatingWorkspace(true)}>
                <Plus size={14} />
              </button>
            </div>
            <div className="ws-list">
              {library.workspaces.map((item) => {
                const count = library.projects.filter((record) => record.workspaceId === item.id).length;
                const active = item.id === workspace.id;
                const editing = editingWorkspace?.id === item.id;
                return (
                  <div
                    key={item.id}
                    className={`ws-item ${active ? 'is-active' : ''}`}
                    onClick={() => selectWorkspace(item.id)}
                  >
                    <Folder size={14} />
                    {editing ? (
                      <input
                        className="ws-name-input"
                        value={editingWorkspace.name}
                        autoFocus
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => setEditingWorkspace({ ...editingWorkspace, name: event.target.value })}
                        onBlur={commitWorkspaceRename}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') commitWorkspaceRename();
                          if (event.key === 'Escape') setEditingWorkspace(null);
                        }}
                      />
                    ) : (
                      <span className="ws-name">{item.name}</span>
                    )}
                    <span className="ws-count">{count}</span>
                    {!editing && (
                      <span className="ws-actions">
                        <button
                          className="ws-icon"
                          title="重命名工作区"
                          onClick={(event) => {
                            event.stopPropagation();
                            setEditingWorkspace({ id: item.id, name: item.name });
                          }}
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          className="ws-icon danger"
                          title="删除工作区"
                          disabled={library.workspaces.length <= 1}
                          onClick={(event) => {
                            event.stopPropagation();
                            deleteWorkspace(item.id);
                          }}
                        >
                          <Trash size={11} />
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {creatingWorkspace ? (
              <form
                className="ws-create-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitWorkspace();
                }}
              >
                <input
                  value={workspaceDraft}
                  autoFocus
                  placeholder="工作区名称"
                  onChange={(event) => setWorkspaceDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      setCreatingWorkspace(false);
                      setWorkspaceDraft('');
                    }
                  }}
                />
                <button type="submit" className="ws-icon" title="创建">
                  <Check size={12} />
                </button>
              </form>
            ) : (
              <button className="ws-add" onClick={() => setCreatingWorkspace(true)}>
                <Plus size={13} /> 新建工作区
              </button>
            )}

            <div className="library-side-foot">
              <span>{library.projects.length} 个作品</span>
              <span>{formatBytes(libraryStore.storageSizeBytes())}</span>
            </div>
          </aside>

          <section className="library-main">
            {historyRecord ? (
              <div className="history-view">
                <div className="history-head">
                  <button
                    className="ghost-btn icon-text-btn"
                    onClick={() => setHistoryProjectId(null)}
                  >
                    <ArrowLeft size={14} /> 返回作品
                  </button>
                  <div className="history-title">
                    <h3>{historyRecord.project.name}</h3>
                    <p>
                      {library.workspaces.find((item) => item.id === historyRecord.workspaceId)?.name ?? '工作区'} ·{' '}
                      {relativeTime(historyRecord.updatedAt)}更新 · {historyRecord.snapshots.length}/{6} 个存档点
                    </p>
                  </div>
                  <button
                    className="primary-btn"
                    disabled={historyRecord.id !== library.activeProjectId}
                    title={
                      historyRecord.id !== library.activeProjectId
                        ? '打开该作品后才能创建新的存档点'
                        : `创建当前版本存档点（⌘S），最多保留 ${6} 个`
                    }
                    onClick={archiveInHistory}
                  >
                    <Save size={14} /> 创建存档点
                  </button>
                </div>

                {historyRecord.id !== library.activeProjectId && (
                  <div className="history-note">
                    这是其他作品的存档历史。回滚会直接更新该作品，打开后即可看到；创建新存档点需要先打开作品。
                  </div>
                )}

                <div className="snapshot-list">
                  {historyRecord.snapshots.length === 0 ? (
                    <div className="snapshot-empty">
                      <History size={22} />
                      <b>还没有存档点</b>
                      <p>
                        打开作品后按 ⌘S（或点右上角存盘按钮）创建快照。系统会保留最近 6 个版本，回滚前还会自动备份当前版本。
                      </p>
                    </div>
                  ) : (
                    historyRecord.snapshots.map((snapshot, index) => (
                      <SnapshotRow
                        key={snapshot.id}
                        snapshot={snapshot}
                        latest={index === 0}
                        onRestore={() => restoreSnapshot(historyRecord, snapshot)}
                        onDelete={() => libraryStore.deleteSnapshot(historyRecord.id, snapshot.id)}
                      />
                    ))
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="library-main-head">
                  <div className="library-title">
                    <h3>{workspace.name}</h3>
                    <span>
                      {workspaceProjects.length} 个作品
                      {search ? ` · 搜索到 ${filteredProjects.length} 个` : ''}
                    </span>
                  </div>
                  <div className="library-actions">
                    <label className="project-search">
                      <Search size={13} />
                      <input
                        value={search}
                        placeholder="搜索作品"
                        onChange={(event) => setSearch(event.target.value)}
                      />
                    </label>
                    <button className="ghost-btn" onClick={() => fileRef.current?.click()}>
                      <Upload size={13} /> 导入
                    </button>
                    <button className="primary-btn" onClick={createProject}>
                      <Plus size={14} /> 新建作品
                    </button>
                  </div>
                </div>

                {filteredProjects.length === 0 ? (
                  <div className="library-empty">
                    <Music size={26} />
                    <b>{search ? '没有找到匹配的作品' : '这个工作区还是空的'}</b>
                    <p>{search ? '换个关键词试试，或清空搜索。' : '新建一首空白作品，或者把示例工程载进来玩玩。'}</p>
                    <div className="library-empty-actions">
                      <button className="primary-btn" onClick={createProject}>
                        <Plus size={14} /> 新建空白作品
                      </button>
                      <button className="ghost-btn" onClick={() => fileRef.current?.click()}>
                        <Upload size={13} /> 导入工程
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="project-grid">
                    {filteredProjects.map((record) => (
                      <ProjectCard
                        key={record.id}
                        record={record}
                        active={record.id === library.activeProjectId}
                        editing={editingProjectId === record.id}
                        onOpen={() => openProject(record)}
                        onHistory={() => setHistoryProjectId(record.id)}
                        onDuplicate={() => duplicateProject(record)}
                        onDelete={() => deleteProject(record)}
                        onStartRename={() => setEditingProjectId(record.id)}
                        onRename={(name) => renameProject(record, name)}
                        onCancelRename={() => setEditingProjectId(null)}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        <footer className="modal-foot library-foot">
          <span className="modal-tip">
            作品与存档点保存在本机浏览器（localStorage）。建议重要作品定期用「导出 → 保存工程文件」备份。
          </span>
          <button className="ghost-btn" onClick={close}>
            关闭
          </button>
        </footer>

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
      </div>
    </div>
  );
}
