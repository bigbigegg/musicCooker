import { describe, expect, it } from 'vitest';
import { composeLocally } from '../src/ai/fallback';
import { applyAIResponse } from '../src/ai/apply';
import { parseAIResponseText, sanitizeAIResponse, AIFormatError } from '../src/ai/validate';
import { createDemoProject } from '../src/lib/styles';
import { encodeMidi } from '../src/audio/midi';
import { beatsPerBar } from '../src/types';

const demo = () => createDemoProject();

describe('本地灵感引擎', () => {
  it('识别“做一首…”并生成完整编曲，而不是只改 BPM', () => {
    const project = demo();
    const response = composeLocally(
      '做一首 72 BPM 的电影配乐，A 小调，弦乐铺底、钢琴琶音、钟琴旋律',
      project,
    );
    expect(response.mode).toBe('arrangement');
    expect(response.arrangement?.style).toBe('cinematic');
    expect(response.arrangement?.bpm).toBe(72);
    expect(response.arrangement?.keyRoot).toBe('A');
    expect(response.arrangement?.keyMode).toBe('minor');
    const outcome = applyAIResponse(project, response, '做一首电影配乐');
    expect(outcome.changed).toBe(true);
    expect(outcome.project.style).toBe('cinematic');
    expect(outcome.project.bpm).toBe(72);
    expect(outcome.project.tracks.length).toBeGreaterThanOrEqual(4);
    const instruments = outcome.project.tracks.map((track) => track.instrument);
    expect(instruments).toContain('strings');
    expect(instruments).toContain('bells');
  });

  it('理解指定小节的局部生成（含中文破折号）', () => {
    const project = demo();
    const response = composeLocally('在第 5–8 小节加弦乐铺底', project);
    expect(response.mode).toBe('ops');
    const ops = response.ops ?? [];
    const addOps = ops.filter((op) => op.type === 'addPart');
    expect(addOps).toHaveLength(1);
    const part = addOps[0].type === 'addPart' ? addOps[0].part : null;
    expect(part?.instrument).toBe('strings');
    expect(part?.startBar).toBe(5);
    expect(part?.bars).toBe(4);
    expect(part?.pattern).toBe('sustain');

    const outcome = applyAIResponse(project, response, '加弦乐');
    const strings = outcome.project.tracks.find((track) => track.instrument === 'strings');
    expect(strings).toBeDefined();
    const clip = strings?.clips[0];
    expect(clip?.start).toBe(16);
    expect(clip?.length).toBe(16);
    expect(clip?.notes.length).toBeGreaterThan(8);
    expect(outcome.project.tracks.filter((track) => track.instrument === 'pad')).toHaveLength(1);
  });

  it('识别指定小节的和弦替换', () => {
    const project = demo();
    const response = composeLocally('第 5–8 小节的和弦换成 Am7 D7 Gmaj7 Cmaj7', project);
    expect(response.mode).toBe('ops');
    const outcome = applyAIResponse(project, response, '换和弦');
    const bpb = beatsPerBar(outcome.project.timeSignature);
    const bar5 = outcome.project.chords.find((chord) => chord.start === 4 * bpb);
    const bar8 = outcome.project.chords.find((chord) => chord.start === 7 * bpb);
    expect(bar5?.symbol).toBe('Am7');
    expect(bar8?.symbol).toBe('Cmaj7');
  });

  it('支持移调 / 速度 / 音量 / 删除音轨', () => {
    const project = demo();
    const transpose = applyAIResponse(project, composeLocally('整体升 2 个半音', project), '');
    expect(transpose.project.keyRoot).toBe(project.keyRoot);
    expect(transpose.project.tracks[0].clips[0].notes[0].pitch).toBe(
      project.tracks[0].clips[0].notes[0].pitch + 2,
    );

    const tempo = applyAIResponse(project, composeLocally('速度改成 90', project), '');
    expect(tempo.project.bpm).toBe(90);

    const softer = applyAIResponse(project, composeLocally('把鼓换成更轻的', project), '');
    const drums = softer.project.tracks.find((track) => track.instrument === 'drums');
    expect(drums?.volume).toBeLessThan(0.6);

    const removed = applyAIResponse(project, composeLocally('删掉鼓', project), '');
    expect(removed.project.tracks.some((track) => track.instrument === 'drums')).toBe(false);
  });

  it('给旋律加和声会生成新的对位音轨', () => {
    const project = demo();
    const response = composeLocally('给旋律加和声', project);
    expect(response.mode).toBe('ops');
    const outcome = applyAIResponse(project, response, '');
    expect(outcome.project.tracks.length).toBe(project.tracks.length + 1);
    const harmony = outcome.project.tracks[outcome.project.tracks.length - 1];
    expect(harmony.name).toContain('和声');
    expect(harmony.clips[0].notes.length).toBeGreaterThan(0);
  });

  it('“只要钢琴”会生成纯钢琴编曲', () => {
    const project = demo();
    const response = composeLocally('做一首 8 小节的 Lo-fi，只要钢琴', project);
    expect(response.mode).toBe('arrangement');
    expect(response.arrangement?.bars).toBe(8);
    const outcome = applyAIResponse(project, response, '');
    expect(outcome.project.tracks).toHaveLength(1);
    expect(outcome.project.tracks[0].instrument).toBe('piano');
  });

  it('不支持的修改不会破坏现有工程', () => {
    const project = demo();
    const response = composeLocally('让它变得更开心一点', project);
    expect(response.mode).toBe('ops');
    expect(response.ops).toHaveLength(0);
    const outcome = applyAIResponse(project, response, '');
    expect(outcome.changed).toBe(false);
    expect(outcome.project.tracks.length).toBe(project.tracks.length);
  });
});

describe('AI 返回校验', () => {
  it('容错解析代码围栏和前后闲聊', () => {
    const text = '好的，这是编曲：\n```json\n{"mode":"ops","summary":"加弦乐","ops":[{"type":"addPart","part":{"role":"pad","instrument":"strings","startBar":5,"bars":4}}]}\n```';
    const response = parseAIResponseText(text);
    expect(response.mode).toBe('ops');
    expect(response.ops?.[0].type).toBe('addPart');
  });

  it('过滤非法乐器与越界小节', () => {
    const response = sanitizeAIResponse({
      mode: 'arrangement',
      summary: 'test',
      arrangement: {
        bpm: 78,
        keyRoot: 'F',
        keyMode: 'minor',
        bars: 8,
        parts: [
          { role: 'chords', instrument: 'theremin', startBar: 1, bars: 99, density: 2 },
          { role: 'drums', instrument: 'drums', startBar: 5, bars: 4, pattern: 'lofi' },
        ],
      },
    });
    const parts = response.arrangement?.parts ?? [];
    expect(parts[0].instrument).toBeUndefined();
    expect(parts[0].bars).toBeLessThanOrEqual(8);
    expect(parts[1].startBar).toBe(5);
  });

  it('抛出可读错误', () => {
    expect(() => parseAIResponseText('抱歉，我无法完成。')).toThrow(AIFormatError);
    expect(() => sanitizeAIResponse({ mode: 'arrangement', summary: 'x', arrangement: { parts: [] } })).toThrow(
      AIFormatError,
    );
  });
});

describe('MIDI 导出', () => {
  it('生成合法的 SMF Format 1 文件', () => {
    const project = demo();
    const bytes = encodeMidi(project);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    const format = (bytes[8] << 8) | bytes[9];
    const trackCount = (bytes[10] << 8) | bytes[11];
    const ppq = (bytes[12] << 8) | bytes[13];
    expect(format).toBe(1);
    expect(trackCount).toBe(project.tracks.length + 1);
    expect(ppq).toBe(480);
    expect(bytes.length).toBeGreaterThan(200);
    const headerEnd = 8 + ((bytes[4] << 24) | (bytes[5] << 16) | (bytes[6] << 8) | bytes[7]);
    expect(headerEnd).toBe(14);
    expect(String.fromCharCode(...bytes.slice(14, 18))).toBe('MTrk');
  });
});
