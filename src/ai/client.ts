import type { Project } from '../types';
import { buildSystemPrompt, buildUserPrompt } from './prompt';
import { composeLocally } from './fallback';
import { parseAIResponseText, AIFormatError } from './validate';
import { maskKey } from './settings';
import type { AIResponse, AISettings, TargetRange } from './types';

export class AIRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIRequestError';
  }
}

interface LLMProxyResponse {
  text?: string;
  provider?: string;
  model?: string;
  error?: string;
}

async function callProxy(body: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
  const response = await fetch('/api/llm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  let data: LLMProxyResponse = {};
  try {
    data = (await response.json()) as LLMProxyResponse;
  } catch {
    data = {};
  }
  if (!response.ok) {
    throw new AIRequestError(data.error || `模型服务返回 ${response.status}`);
  }
  if (!data.text) throw new AIRequestError('模型没有返回内容');
  return data.text;
}

export interface AssistantRequest {
  prompt: string;
  project: Project;
  settings: AISettings;
  targetRange?: TargetRange | null;
  signal?: AbortSignal;
}

export async function requestAI(options: AssistantRequest): Promise<AIResponse> {
  const { prompt, project, settings, targetRange, signal } = options;
  if (settings.provider === 'local') {
    return composeLocally(prompt, project, targetRange);
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 95_000);
  const combinedSignal = signal ?? controller.signal;
  try {
    const text = await callProxy(
      {
        provider: settings.provider,
        baseURL: settings.baseURL,
        model: settings.model,
        apiKey: settings.apiKey,
        temperature: 0.75,
        maxTokens: 4096,
        json: true,
        messages: [
          { role: 'system', content: buildSystemPrompt() },
          { role: 'user', content: buildUserPrompt(project, prompt, targetRange) },
        ],
      },
      combinedSignal,
    );
    return parseAIResponseText(text, 'remote');
  } catch (error) {
    // 云端失败时不断掉用户的工作流：自动降级到本地灵感引擎
    const reason = error instanceof Error ? error.message : String(error);
    const local = composeLocally(prompt, project, targetRange);
    local.raw = reason;
    if (error instanceof AIFormatError) {
      local.summary = `模型返回格式异常，已用本地灵感引擎完成：${local.summary}`;
    } else if (error instanceof DOMException && error.name === 'AbortError') {
      local.summary = `云端模型响应超时，已用本地灵感引擎完成：${local.summary}`;
    } else {
      local.summary = `云端模型暂不可用（${reason}），已用本地灵感引擎完成：${local.summary}`;
    }
    return local;
  } finally {
    window.clearTimeout(timeout);
  }
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
}

export async function testConnection(settings: AISettings): Promise<ConnectionTestResult> {
  if (settings.provider === 'local') {
    return { ok: true, message: '本地灵感引擎随时可用，不需要 API Key。' };
  }
  if (!settings.apiKey) {
    return { ok: false, message: '请先填写 API Key（也可以使用服务端环境变量）。' };
  }
  try {
    const text = await callProxy({
      provider: settings.provider,
      baseURL: settings.baseURL,
      model: settings.model,
      apiKey: settings.apiKey,
      temperature: 0,
      maxTokens: 24,
      messages: [{ role: 'user', content: '只回复两个字：可用' }],
    });
    return { ok: true, message: `连接成功：${text.trim().slice(0, 40)}（密钥 ${maskKey(settings.apiKey)}）` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}
