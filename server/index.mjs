#!/usr/bin/env node
/**
 * MusicCooker 本地服务：
 *  - 生产环境托管 dist/ 静态文件
 *  - /api/llm 代理 OpenAI 兼容 / Anthropic 接口，API Key 只存在本机
 *
 * 环境变量：
 *   MUSICCOOKER_API_PORT=8787
 *   OPENAI_API_KEY=...
 *   OPENAI_BASE_URL=https://api.openai.com/v1
 *   MUSICCOOKER_OPENAI_BASE_URL=https://api.openai.com/v1
 *   ANTHROPIC_API_KEY=...
 *   MUSICCOOKER_ANTHROPIC_BASE_URL=https://api.anthropic.com
 */

import http from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAssetPath } from './asset-path.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const dataDir = path.resolve(root, process.env.MUSICCOOKER_DATA_DIR || 'data/generated');
const MAX_AUDIO_BYTES = 200 * 1024 * 1024;
const port = Number(process.env.MUSICCOOKER_API_PORT || process.env.PORT || 8788);
const host = '127.0.0.1';

try {
  const envText = await readFile(path.join(root, '.env'), 'utf8');
  for (const line of envText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const index = trimmed.indexOf('=');
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, '');
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
} catch {
  /* 没有 .env 也没关系 */
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
};

const MAX_BODY_BYTES = 2 * 1024 * 1024;

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readBody(req) {
  return await new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('请求不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function trimBaseURL(value, fallback) {
  const base = (value || fallback).trim().replace(/\/+$/, '');
  return base;
}

async function callOpenAI(config) {
  const endpoint = `${config.baseURL}/chat/completions`;
  const payload = {
    model: config.model,
    messages: config.messages,
    temperature: config.temperature ?? 0.7,
    max_tokens: config.maxTokens ?? 4096,
  };
  if (config.json) payload.response_format = { type: 'json_object' };

  const attempt = async (withJson) => {
    const body = { ...payload };
    if (!withJson) delete body.response_format;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(110_000),
    });
    return { response, body };
  };

  let { response } = await attempt(Boolean(config.json));
  if (!response.ok && config.json && response.status === 400) {
    ({ response } = await attempt(false));
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`OpenAI 兼容接口返回 ${response.status}：${text.slice(0, 300)}`);
  }
  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('模型没有返回文本内容');
  return { text, usage: data.usage };
}

async function callAnthropic(config) {
  const base = config.baseURL.endsWith('/v1') ? config.baseURL : `${config.baseURL}/v1`;
  const endpoint = `${base}/messages`;
  const system = config.messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  const messages = config.messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({ role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content }));
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: config.maxTokens ?? 4096,
      temperature: config.temperature ?? 0.7,
      system,
      messages,
    }),
    signal: AbortSignal.timeout(110_000),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Anthropic 接口返回 ${response.status}：${text.slice(0, 300)}`);
  }
  const data = await response.json();
  const text = Array.isArray(data?.content)
    ? data.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('')
    : '';
  if (!text.trim()) throw new Error('模型没有返回文本内容');
  return { text, usage: data.usage };
}

async function handleLLM(req, res) {
  let body;
  try {
    body = await readBody(req);
  } catch (error) {
    json(res, 400, { error: error.message });
    return;
  }
  const provider = body.provider === 'anthropic' ? 'anthropic' : 'openai';
  const apiKey =
    (typeof body.apiKey === 'string' && body.apiKey.trim()) ||
    (provider === 'anthropic' ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY) ||
    '';
  if (!apiKey) {
    json(res, 400, {
      error:
        provider === 'anthropic'
          ? '没有 API Key：在设置里填写，或设置环境变量 ANTHROPIC_API_KEY'
          : '没有 API Key：在设置里填写，或设置环境变量 OPENAI_API_KEY',
    });
    return;
  }
  const defaultBase =
    provider === 'anthropic'
      ? process.env.MUSICCOOKER_ANTHROPIC_BASE_URL || 'https://api.anthropic.com'
      : process.env.MUSICCOOKER_OPENAI_BASE_URL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const config = {
    provider,
    baseURL: trimBaseURL(typeof body.baseURL === 'string' ? body.baseURL : '', defaultBase),
    model:
      (typeof body.model === 'string' && body.model.trim()) ||
      (provider === 'anthropic' ? 'claude-3-5-sonnet-latest' : 'gpt-4o-mini'),
    apiKey,
    messages: Array.isArray(body.messages) ? body.messages : [],
    temperature: typeof body.temperature === 'number' ? body.temperature : 0.7,
    maxTokens: typeof body.maxTokens === 'number' ? body.maxTokens : 4096,
    json: Boolean(body.json),
  };
  if (!Array.isArray(config.messages) || config.messages.length === 0) {
    json(res, 400, { error: 'messages 不能为空' });
    return;
  }
  try {
    const result = provider === 'anthropic' ? await callAnthropic(config) : await callOpenAI(config);
    json(res, 200, {
      text: result.text,
      provider,
      model: config.model,
      usage: result.usage ?? null,
    });
  } catch (error) {
    const message = error?.name === 'TimeoutError' ? '模型请求超时（110 秒）' : error.message || String(error);
    json(res, 502, { error: message });
  }
}

async function readRawBody(req, maxBytes) {
  return await new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('文件过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function handleAssetImport(req, res, url) {
  const rawName = url.searchParams.get('filename') || 'audio.wav';
  const fileName =
    path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'audio.wav';
  const ext = path.extname(fileName).toLowerCase();
  if (!['.wav', '.mp3', '.flac', '.ogg', '.m4a'].includes(ext)) {
    json(res, 400, { error: '不支持的音频格式' });
    return;
  }
  let body;
  try {
    body = await readRawBody(req, MAX_AUDIO_BYTES);
  } catch (error) {
    json(res, 413, { error: error.message });
    return;
  }
  if (body.length === 0) {
    json(res, 400, { error: '空文件' });
    return;
  }
  const assetId = `imports/${randomUUID()}/${fileName}`;
  const target = resolveAssetPath(dataDir, assetId);
  if (!target) {
    json(res, 400, { error: '非法文件名' });
    return;
  }
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, body);
  json(res, 200, { assetId, bytes: body.length });
}

async function handleAssetGet(req, res, assetId) {
  const filePath = resolveAssetPath(dataDir, assetId);
  if (!filePath) {
    json(res, 403, { error: 'forbidden' });
    return;
  }
  let info;
  try {
    info = await stat(filePath);
  } catch {
    json(res, 404, { error: 'not found' });
    return;
  }
  if (!info.isFile()) {
    json(res, 404, { error: 'not found' });
    return;
  }
  const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=([0-9]*)-([0-9]*)$/.exec(range);
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
    if (start > end || start >= info.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Type': type,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${info.size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': info.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

async function serveStatic(req, res) {
  if (!existsSync(dist)) {
    json(res, 404, { error: '还没有构建前端：请先运行 npm run build，或使用 npm run dev 进行开发' });
    return;
  }
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.resolve(dist, relative);
  if (!filePath.startsWith(dist + path.sep) && filePath !== path.join(dist, 'index.html')) {
    json(res, 403, { error: 'forbidden' });
    return;
  }
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) throw new Error('not a file');
    const content = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': relative === 'index.html' ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(content);
  } catch {
    // SPA 路由回退
    try {
      const content = await readFile(path.join(dist, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(content);
    } catch {
      json(res, 404, { error: 'not found' });
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/health') {
    json(res, 200, { ok: true, service: 'musiccooker', dist: existsSync(dist), time: new Date().toISOString() });
    return;
  }
  if (url.pathname === '/api/config') {
    json(res, 200, {
      hasOpenAIKey: Boolean(process.env.OPENAI_API_KEY),
      hasAnthropicKey: Boolean(process.env.ANTHROPIC_API_KEY),
      defaultOpenAIBaseURL: 'https://api.openai.com/v1',
      defaultAnthropicBaseURL: 'https://api.anthropic.com',
    });
    return;
  }
  if (url.pathname === '/api/assets/import') {
    if (req.method !== 'POST') {
      json(res, 405, { error: '只支持 POST' });
      return;
    }
    await handleAssetImport(req, res, url);
    return;
  }
  if (url.pathname.startsWith('/api/assets/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      json(res, 405, { error: '不支持的方法' });
      return;
    }
    const assetId = decodeURIComponent(url.pathname.slice('/api/assets/'.length));
    await handleAssetGet(req, res, assetId);
    return;
  }
  if (url.pathname === '/api/llm') {
    if (req.method !== 'POST') {
      json(res, 405, { error: '只支持 POST' });
      return;
    }
    await handleLLM(req, res);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    json(res, 405, { error: '不支持的方法' });
    return;
  }
  await serveStatic(req, res);
});

server.listen(port, host, () => {
  const hasKey = Boolean(process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY);
  console.log(`MusicCooker API  http://${host}:${port}`);
  console.log(`  静态目录: ${existsSync(dist) ? dist : '（未构建，npm run dev 可用 Vite）'}`);
  console.log(`  服务端密钥: ${hasKey ? '已配置' : '未配置（可在页面设置里填写）'}`);
});

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
