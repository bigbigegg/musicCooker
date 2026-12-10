import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import { store } from './state/store';
import { playbackEngine } from './audio/engine';
import { renderProjectToBuffer, renderProjectToWav } from './audio/export';
import { encodeMidi } from './audio/midi';
import { createDemoProject } from './lib/styles';

const container = document.getElementById('root');
if (!container) throw new Error('找不到 #root');

createRoot(container).render(<App />);

// 本地调试 / 自动化验收入口（不参与 UI，也不会上传任何数据）
(window as unknown as Record<string, unknown>).__musiccooker = {
  store,
  playbackEngine,
  renderProjectToBuffer,
  renderProjectToWav,
  encodeMidi,
  createDemoProject,
};
