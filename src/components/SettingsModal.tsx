import { useEffect, useState } from 'react';
import { store, useStore } from '../state/store';
import { saveAISettings } from '../ai/settings';
import { testConnection, type ConnectionTestResult } from '../ai/client';
import type { AISettings } from '../ai/types';
import { createDemoProject } from '../lib/styles';
import { libraryStore } from '../state/library';
import { playbackEngine } from '../audio/engine';
import { Check, Sparkles, X } from './Icons';

const PROVIDERS: Array<{
  id: AISettings['provider'];
  emoji: string;
  title: string;
  description: string;
}> = [
  {
    id: 'local',
    emoji: '🍳',
    title: '本地灵感引擎',
    description: '开箱即用，不需要 API Key。关键词解析 + 风格配方，离线也能编曲。',
  },
  {
    id: 'openai',
    emoji: '🤖',
    title: 'OpenAI 兼容',
    description: '支持 OpenAI、DeepSeek、Moonshot 等任何兼容 /chat/completions 的服务。',
  },
  {
    id: 'anthropic',
    emoji: '🧠',
    title: 'Anthropic Claude',
    description: '使用 Claude 系列模型，适合理解更复杂的编曲修改需求。',
  },
];

interface ServerConfig {
  hasOpenAIKey: boolean;
  hasAnthropicKey: boolean;
}

const PROVIDER_DEFAULTS: Record<'openai' | 'anthropic', { baseURL: string; model: string }> = {
  openai: { baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  anthropic: { baseURL: 'https://api.anthropic.com', model: 'claude-3-5-sonnet-latest' },
};

const KNOWN_BASE_URLS = ['', 'https://api.openai.com/v1', 'https://api.anthropic.com'];
const KNOWN_MODELS = ['', 'gpt-4o-mini', 'claude-3-5-sonnet-latest'];

export default function SettingsModal() {
  const { ui } = useStore();
  const [draft, setDraft] = useState<AISettings>(ui.settings);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ConnectionTestResult | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [serverConfig, setServerConfig] = useState<ServerConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/config')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled && data) setServerConfig({ hasOpenAIKey: Boolean(data.hasOpenAIKey), hasAnthropicKey: Boolean(data.hasAnthropicKey) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') store.setUi({ settingsOpen: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const close = () => store.setUi({ settingsOpen: false });

  const save = () => {
    saveAISettings(draft);
    store.setUi({ settings: draft, settingsOpen: false });
    store.toast('AI 设置已保存', 'success');
  };

  const runTest = async () => {
    setTesting(true);
    setResult(null);
    const outcome = await testConnection(draft);
    setResult(outcome);
    setTesting(false);
  };

  const serverHasKey =
    draft.provider === 'openai' ? serverConfig?.hasOpenAIKey : draft.provider === 'anthropic' ? serverConfig?.hasAnthropicKey : false;

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div className="modal settings-modal" role="dialog" aria-modal="true" aria-label="AI 设置">
        <header className="modal-head">
          <div>
            <h2>AI 设置</h2>
            <p>选择用哪个大脑来编曲。密钥只保存在这台电脑的浏览器里。</p>
          </div>
          <button className="icon-btn" onClick={close} title="关闭">
            <X size={17} />
          </button>
        </header>

        <div className="modal-body">
          <div className="provider-grid">
            {PROVIDERS.map((provider) => (
              <button
                key={provider.id}
                className={`provider-card ${draft.provider === provider.id ? 'is-active' : ''}`}
                onClick={() => {
                  const next: AISettings = { ...draft, provider: provider.id };
                  if (provider.id !== 'local') {
                    const defaults = PROVIDER_DEFAULTS[provider.id];
                    if (KNOWN_BASE_URLS.includes(draft.baseURL)) next.baseURL = defaults.baseURL;
                    if (KNOWN_MODELS.includes(draft.model)) next.model = defaults.model;
                  }
                  setDraft(next);
                  setResult(null);
                }}
              >
                <span className="provider-emoji">{provider.emoji}</span>
                <b>{provider.title}</b>
                <small>{provider.description}</small>
                {draft.provider === provider.id && (
                  <span className="provider-check">
                    <Check size={13} />
                  </span>
                )}
              </button>
            ))}
          </div>

          {draft.provider !== 'local' && (
            <div className="settings-fields">
              <label className="settings-field">
                <span>
                  API Base URL
                  <small>通常以 /v1 结尾，例如 https://api.openai.com/v1</small>
                </span>
                <input
                  value={draft.baseURL}
                  spellCheck={false}
                  placeholder={draft.provider === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'}
                  onChange={(event) => setDraft({ ...draft, baseURL: event.target.value.trim() })}
                />
              </label>
              <label className="settings-field">
                <span>
                  模型
                  <small>{draft.provider === 'anthropic' ? 'Claude 模型名' : '支持 gpt-4o-mini / deepseek-chat 等'}</small>
                </span>
                <input
                  value={draft.model}
                  spellCheck={false}
                  placeholder={draft.provider === 'anthropic' ? 'claude-3-5-sonnet-latest' : 'gpt-4o-mini'}
                  onChange={(event) => setDraft({ ...draft, model: event.target.value.trim() })}
                />
              </label>
              <label className="settings-field">
                <span>
                  API Key
                  <small>请求经本地服务转发，不会发送到 MusicCooker 以外的服务器</small>
                </span>
                <div className="key-input">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={draft.apiKey}
                    spellCheck={false}
                    placeholder={serverHasKey ? '服务端已配置，可留空' : 'sk-...'}
                    onChange={(event) => setDraft({ ...draft, apiKey: event.target.value.trim() })}
                  />
                  <button type="button" className="mini-link" onClick={() => setShowKey((value) => !value)}>
                    {showKey ? '隐藏' : '显示'}
                  </button>
                </div>
              </label>
              {serverHasKey && (
                <p className="settings-hint success">
                  <Check size={13} /> 检测到服务端环境变量里已有密钥，留空也能调用。
                </p>
              )}
              <div className="settings-test">
                <button className="ghost-btn" onClick={() => void runTest()} disabled={testing}>
                  {testing ? '连接中…' : '测试连接'}
                </button>
                {result && <span className={`test-result ${result.ok ? 'ok' : 'bad'}`}>{result.message}</span>}
              </div>
            </div>
          )}

          {draft.provider === 'local' && (
            <div className="local-note">
              <Sparkles size={16} />
              <div>
                <b>零配置，立即可用</b>
                <p>
                  本地引擎会把“雨夜 Lo-fi”“第 5–8 小节加弦乐”“换成 Am7 D7”这类描述直接变成编曲。想要更自由的创作，再接入大模型即可。
                </p>
              </div>
            </div>
          )}

          <div className="settings-danger">
            <div>
              <b>本地数据</b>
              <small>工程会自动保存在浏览器中。载入示例会替换当前工程（可先导出备份）。</small>
            </div>
            <button
              className="ghost-btn"
              onClick={() => {
                if (!window.confirm('载入示例工程会替换当前工程，确定吗？')) return;
                playbackEngine.pause();
                const demo = libraryStore.createProject(createDemoProject());
                store.resetProject(demo);
                store.toast('示例工程已载入', 'success');
                close();
              }}
            >
              载入示例工程
            </button>
          </div>
        </div>

        <footer className="modal-foot">
          <span className="modal-tip">提示：也可以用环境变量 OPENAI_API_KEY / ANTHROPIC_API_KEY 配置</span>
          <div className="modal-actions">
            <button className="ghost-btn" onClick={close}>
              取消
            </button>
            <button className="primary-btn" onClick={save}>
              保存设置
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
