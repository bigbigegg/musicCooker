import { playbackEngine } from '../audio/engine';
import { cloneProject } from '../lib/project';
import { libraryStore, type SnapshotResult } from './library';
import { store } from './store';

/** 打开作品库前先把当前工程写回作品库，避免刚改的内容还没到自动保存周期。 */
export function openLibrary(): void {
  libraryStore.saveProject(store.state.project);
  store.setUi({ libraryOpen: true });
}

/** 打开作品库中的工程；会暂停播放并重置编辑器。 */
export function openProjectFromLibrary(projectId: string): boolean {
  const project = libraryStore.setActiveProject(projectId);
  if (!project) return false;
  playbackEngine.pause();
  store.resetProject(cloneProject(project));
  store.setUi({ libraryOpen: false });
  return true;
}

/** 创建当前工程的存档点（版本快照）。 */
export function archiveCurrentProject(): SnapshotResult {
  const project = store.state.project;
  libraryStore.saveProject(project);
  return libraryStore.addSnapshot(project.id, project);
}

export function notifyArchiveResult(result: SnapshotResult): void {
  if (result.ok) {
    store.toast('已创建存档点，可在「作品库 → 存档历史」里恢复', 'success');
  } else if (result.reason === 'duplicate') {
    store.toast('当前工程已保存；内容没有变化，无需新建存档点', 'info');
  } else if (result.reason === 'not-found') {
    store.toast('作品库中找不到当前工程，已尝试重新保存', 'error');
  } else {
    store.toast('工程已保存，但存档点写入失败，本地存储可能已满', 'error');
  }
}
