import { DEFAULT_AI_SETTINGS, type AISettings, type TargetRange } from './types';

const STORAGE_KEY = 'musiccooker.ai.settings.v1';

export function loadAISettings(): AISettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AISettings>;
    const provider =
      parsed.provider === 'openai' || parsed.provider === 'anthropic' || parsed.provider === 'local'
        ? parsed.provider
        : DEFAULT_AI_SETTINGS.provider;
    let baseURL = typeof parsed.baseURL === 'string' && parsed.baseURL ? parsed.baseURL : DEFAULT_AI_SETTINGS.baseURL;
    let model = typeof parsed.model === 'string' && parsed.model ? parsed.model : DEFAULT_AI_SETTINGS.model;
    if (provider === 'anthropic' && /api\.openai\.com/.test(baseURL)) {
      baseURL = 'https://api.anthropic.com';
      if (model === 'gpt-4o-mini') model = 'claude-3-5-sonnet-latest';
    }
    if (provider === 'openai' && /api\.anthropic\.com/.test(baseURL)) {
      baseURL = 'https://api.openai.com/v1';
      if (model === 'claude-3-5-sonnet-latest') model = 'gpt-4o-mini';
    }
    return {
      provider,
      baseURL,
      model,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    };
  } catch {
    return { ...DEFAULT_AI_SETTINGS };
  }
}

export function saveAISettings(settings: AISettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* 隐私模式下忽略 */
  }
}

export function maskKey(key: string): string {
  if (!key) return '未填写';
  if (key.length <= 8) return '••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export type { TargetRange };
