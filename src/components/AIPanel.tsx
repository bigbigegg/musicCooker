import { useEffect, useRef, useState } from 'react';
import { store, useStore } from '../state/store';
import { requestAI } from '../ai/client';
import { applyAIResponse } from '../ai/apply';
import { modelLabel } from '../ai/prompt';
import { locateClip } from '../lib/edits';
import { beatsPerBar } from '../types';
import { clamp, formatBarRange } from '../lib/format';
import { Alert, Send, Settings, Sparkles, X } from './Icons';
import NumberField from './NumberField';

const STARTERS = [
  {
    emoji: '🌧️',
    label: 'Lo-fi 夜雨',
    prompt: '做一首 78 BPM 的 Lo-fi，F 小调，雨夜氛围，电钢琴、贝斯、松弛鼓组',
  },
  {
    emoji: '🎬',
    label: '电影配乐',
    prompt: '来一首 72 BPM 的电影配乐，A 小调，弦乐铺底、钢琴琶音、钟琴旋律',
  },
  {
    emoji: '⚡',
    label: '电子舞曲',
    prompt: '做一首 124 BPM 的电子舞曲，F 小调，铺底、琶音、四四拍鼓组',
  },
  {
    emoji: '🎷',
    label: '爵士三重奏',
    prompt: '来一段 92 BPM 的爵士三重奏，C 小调，钢琴、行走贝斯、鼓刷',
  },
];

const EDIT_CHIPS = [
  { label: '第 5–8 小节换和弦', prompt: '第 5–8 小节的和弦换成 Am7 D7 Gmaj7 Cmaj7' },
  { label: '加一段弦乐', prompt: '在第 9–12 小节加弦乐铺底' },
  { label: '加一轨贝斯', prompt: '在第 1–8 小节加贝斯' },
  { label: '整体升 2 个半音', prompt: '整体升 2 个半音' },
];

type ChatMessage = ReturnType<typeof useStore>['ui']['messages'][number];

function MessageBody({ message }: { message: ChatMessage }) {
  return (
    <div className="msg-body">
      {message.text.split('\n').map((line, index) =>
        line.trim() ? <p key={index}>{line}</p> : <br key={index} />,
      )}
      {message.detail && message.detail.trim() && (
        <ul className="msg-detail">
          {message.detail
            .split('\n')
            .filter(Boolean)
            .map((line, index) => (
              <li key={index}>{line}</li>
            ))}
        </ul>
      )}
      <div className="msg-meta">
        {message.role === 'assistant' && message.source && (
          <span className="source-chip">{message.source === 'local' ? '本地灵感引擎' : '云端模型'}</span>
        )}
        <time>{new Date(message.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
      </div>
    </div>
  );
}

export default function AIPanel() {
  const { project, ui } = useStore();
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const busy = ui.aiBusy;
  const messages = ui.messages;
  const selected = locateClip(project, ui.selectedClipId);

  useEffect(() => {
    const element = listRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
  }, [messages.length, busy, ui.aiSteps]);

  useEffect(() => {
    if (!busy) return;
    const steps = ['正在理解你的画面感…', '设计和弦走向…', '安排乐器与节奏…', '混音与人性化润色…'];
    let index = 0;
    const timer = window.setInterval(() => {
      index = Math.min(index + 1, steps.length - 1);
      store.setUi({ aiSteps: steps[index] });
    }, 900);
    return () => window.clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    const element = textRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(120, Math.max(52, element.scrollHeight))}px`;
  }, [input]);

  const targetRange =
    ui.targetMode === 'range'
      ? {
          startBar: clamp(ui.targetStart, 1, project.bars),
          bars: clamp(ui.targetBars, 1, Math.max(1, project.bars - clamp(ui.targetStart, 1, project.bars) + 1)),
        }
      : null;

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || busy) return;
    setInput('');
    store.addMessage({ role: 'user', text });
    store.setUi({ aiBusy: true, aiSteps: '正在理解你的画面感…' });
    try {
      const response = await requestAI({
        prompt: text,
        project: store.state.project,
        settings: ui.settings,
        targetRange,
      });
      const outcome = applyAIResponse(store.state.project, response, text);
      if (outcome.changed) {
        store.setProject(outcome.project, {
          history: true,
          ui: outcome.focus
            ? {
                selectedTrackId: outcome.focus.trackId,
                selectedClipId: outcome.focus.clipId,
                showPianoRoll: false,
              }
            : undefined,
        });
        store.toast(
          response.mode === 'arrangement' ? '新编曲已就位，按空格试听' : '编曲已更新，按空格试听',
          'success',
        );
      }
      const detail = outcome.messages
        .filter((line) => line && line !== response.summary)
        .slice(0, 10)
        .join('\n');
      store.addMessage({
        role: 'assistant',
        text: response.summary,
        detail: detail || undefined,
        source: response.source,
      });
    } catch (error) {
      store.addMessage({
        role: 'assistant',
        text: `这次没有成功：${(error as Error).message}\n可以换个说法，或者稍后再试。`,
        error: true,
      });
    } finally {
      store.setUi({ aiBusy: false, aiSteps: null });
    }
  };

  const useSelectedClipRange = () => {
    if (!selected) return;
    const bpb = beatsPerBar(project.timeSignature);
    const startBar = Math.floor(selected.clip.start / bpb) + 1;
    const bars = Math.max(1, Math.round(selected.clip.length / bpb));
    store.setUi({ targetMode: 'range', targetStart: startBar, targetBars: Math.min(bars, project.bars - startBar + 1) });
  };

  const setTargetStart = (value: number) => {
    const start = clamp(value, 1, project.bars);
    store.setUi({ targetStart: start, targetBars: clamp(ui.targetBars, 1, project.bars - start + 1) });
  };

  const setTargetBars = (value: number) => {
    store.setUi({ targetBars: clamp(value, 1, Math.max(1, project.bars - ui.targetStart + 1)) });
  };

  const showStarters = messages.filter((message) => message.role === 'user').length === 0;

  return (
    <aside className="ai-panel">
      <div className="ai-aura" aria-hidden="true" />
      <header className="ai-head">
        <div className="ai-title">
          <span className="ai-orb">
            <Sparkles size={16} />
          </span>
          <div>
            <b>AI 烹饪助手</b>
            <small>{modelLabel(ui.settings)}</small>
          </div>
        </div>
        <div className="ai-head-actions">
          <button className="icon-btn small" title="AI 设置" onClick={() => store.setUi({ settingsOpen: true })}>
            <Settings size={15} />
          </button>
          <button className="icon-btn small" title="收起" onClick={() => store.setUi({ aiOpen: false })}>
            <X size={15} />
          </button>
        </div>
      </header>

      <div className="ai-target">
        <div className="ai-target-row">
          <span className="ai-target-label">作用范围</span>
          <div className="segmented">
            <button
              className={ui.targetMode === 'all' ? 'active' : ''}
              onClick={() => store.setUi({ targetMode: 'all' })}
            >
              全曲
            </button>
            <button
              className={`${ui.targetMode === 'range' ? 'active' : ''}`}
              onClick={() => {
                if (selected) useSelectedClipRange();
                else store.setUi({ targetMode: 'range' });
              }}
            >
              指定小节
            </button>
          </div>
          {selected && ui.targetMode === 'range' && (
            <button className="mini-link" onClick={useSelectedClipRange}>
              用当前片段
            </button>
          )}
        </div>
        {ui.targetMode === 'range' && (
          <div className="ai-target-inputs">
            <label>
              第
              <NumberField value={ui.targetStart} min={1} max={project.bars} onCommit={setTargetStart} className="mini-number" />
              小节起
            </label>
            <label>
              共
              <NumberField value={ui.targetBars} min={1} max={project.bars} onCommit={setTargetBars} className="mini-number" />
              小节
            </label>
            <span className="ai-target-summary">{formatBarRange(targetRange!.startBar, targetRange!.bars)}</span>
          </div>
        )}
      </div>

      <div className="ai-messages" ref={listRef}>
        {messages.map((message) => (
          <div key={message.id} className={`msg ${message.role} ${message.error ? 'is-error' : ''}`}>
            {message.role === 'assistant' && (
              <span className="msg-avatar">
                {message.error ? <Alert size={14} /> : <Sparkles size={14} />}
              </span>
            )}
            <MessageBody message={message} />
          </div>
        ))}
        {busy && (
          <div className="msg assistant pending">
            <span className="msg-avatar">
              <Sparkles size={14} />
            </span>
            <div className="msg-body">
              <div className="pending-line">
                <span className="typing">
                  <i />
                  <i />
                  <i />
                </span>
                {ui.aiSteps ?? '正在编排…'}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="ai-footer">
        {showStarters && (
          <div className="starter-grid">
            {STARTERS.map((starter) => (
              <button key={starter.label} className="starter-card" disabled={busy} onClick={() => void send(starter.prompt)}>
                <span className="starter-emoji">{starter.emoji}</span>
                <span>{starter.label}</span>
              </button>
            ))}
          </div>
        )}
        <div className="edit-chips">
          {EDIT_CHIPS.map((chip) => (
            <button key={chip.label} disabled={busy} onClick={() => void send(chip.prompt)}>
              {chip.label}
            </button>
          ))}
        </div>
        <div className={`composer ${busy ? 'is-busy' : ''}`}>
          <textarea
            ref={textRef}
            value={input}
            placeholder={ui.targetMode === 'range' ? `说说想怎么改第 ${targetRange?.startBar} 小节起…` : '描述你想要的音乐，或要修改的地方…'}
            rows={2}
            disabled={busy}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <div className="composer-bar">
            <span className="composer-hint">
              {targetRange ? `仅修改 ${formatBarRange(targetRange.startBar, targetRange.bars)}` : 'Enter 发送 · Shift+Enter 换行'}
            </span>
            <button className="send-btn" disabled={!input.trim() || busy} onClick={() => void send()} title="发送（Enter）">
              <Send size={16} />
            </button>
          </div>
        </div>
        <p className="ai-disclaimer">生成内容会直接写进时间线，随时可以手动改</p>
      </div>
    </aside>
  );
}
