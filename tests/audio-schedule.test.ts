import { describe, expect, it } from 'vitest';
import { adjustAudioPlan, audioSignature, limitAudioPlan, planAudioClip } from '../src/audio/audio-schedule';
import { computePeaks } from '../src/audio/assets';
import { emptyProject } from '../src/lib/project';
import type { AudioClip } from '../src/types';

function clip(overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    id: 'c1',
    name: 'vocals',
    assetId: 'imports/x/vocals.wav',
    startBeat: 0,
    lengthBeats: 8,
    offsetSeconds: 0,
    sourceDuration: 10,
    sourceBpm: 120,
    gainDb: 0,
    fadeIn: 0,
    fadeOut: 0,
    ...overrides,
  };
}

describe('audio clip scheduling', () => {
  it('keeps original speed when project and source bpm match', () => {
    const plan = planAudioClip(clip(), 120, 0);
    expect(plan?.playbackRate).toBe(1);
    expect(plan?.when).toBe(0);
    expect(plan?.offset).toBe(0);
    expect(plan?.duration).toBe(4);
    expect(plan?.outputSeconds).toBe(4);
  });

  it('speeds up when project bpm is higher than source bpm', () => {
    const plan = planAudioClip(clip({ lengthBeats: 4, sourceBpm: 60 }), 120, 0);
    expect(plan?.playbackRate).toBe(2);
    expect(plan?.duration).toBe(4);
    expect(plan?.outputSeconds).toBe(2);
  });

  it('advances the source offset when starting mid-clip', () => {
    const plan = planAudioClip(clip(), 120, 2);
    expect(plan?.when).toBe(0);
    expect(plan?.offset).toBe(1);
    expect(plan?.duration).toBe(3);
    expect(plan?.outputSeconds).toBe(3);
  });

  it('continues an in-progress fade when starting mid-clip', () => {
    const plan = planAudioClip(clip({ fadeIn: 2, fadeOut: 2 }), 120, 3);
    expect(plan?.startGain).toBeCloseTo(0.75, 5);
    expect(plan?.fadeIn).toBeCloseTo(0.5, 5);
    expect(plan?.fadeOut).toBeCloseTo(2, 5);
  });

  it('starts at full gain when playback begins after the fade-in', () => {
    const plan = planAudioClip(clip({ fadeIn: 1 }), 120, 4);
    expect(plan?.startGain).toBe(1);
    expect(plan?.fadeIn).toBe(0);
  });

  it('ends output at the audible source window', () => {
    const plan = planAudioClip(clip({ lengthBeats: 16, offsetSeconds: 9, fadeOut: 2 }), 120, 0);
    expect(plan?.outputSeconds).toBeCloseTo(1, 5);
    expect(plan?.fadeOut).toBeCloseTo(1, 5);
  });

  it('advances the start gain when the buffer loads late inside a fade', () => {
    const base = planAudioClip(clip({ fadeIn: 2 }), 120, 2)!;
    const adjusted = adjustAudioPlan(base, 0.5)!;
    expect(adjusted.startGain).toBeCloseTo(0.75, 5);
    expect(adjusted.fadeIn).toBeCloseTo(0.5, 5);
  });

  it('adjusts a plan when the buffer loads late', () => {
    const base = planAudioClip(clip(), 120, 0)!;
    const adjusted = adjustAudioPlan(base, 1);
    expect(adjusted?.offset).toBe(1);
    expect(adjusted?.duration).toBe(3);
    expect(adjusted?.outputSeconds).toBe(3);
    expect(adjustAudioPlan(base, 9)).toBeNull();
  });

  it('leaves a plan untouched when no output window is set', () => {
    const plan = planAudioClip(clip(), 120, 0)!;
    expect(limitAudioPlan(plan, Infinity)).toBe(plan);
  });

  it('drops clips that start at or after the output window', () => {
    const plan = planAudioClip(clip({ startBeat: 2 }), 120, 0)!;
    expect(plan.when).toBe(1);
    expect(limitAudioPlan(plan, 1)).toBeNull();
    expect(limitAudioPlan(plan, 0.5)).toBeNull();
  });

  it('truncates output, duration, and fades to the remaining window', () => {
    const plan = planAudioClip(clip({ fadeIn: 2, fadeOut: 2 }), 120, 0)!;
    const limited = limitAudioPlan(plan, 3)!;
    expect(limited.when).toBe(0);
    expect(limited.offset).toBe(0);
    expect(limited.outputSeconds).toBe(3);
    expect(limited.duration).toBe(3);
    expect(limited.fadeIn).toBe(2);
    expect(limited.fadeOut).toBe(1);
  });

  it('scales the truncated source duration by playback rate', () => {
    const plan = planAudioClip(clip({ lengthBeats: 4, sourceBpm: 60 }), 120, 0)!;
    expect(plan.playbackRate).toBe(2);
    expect(plan.outputSeconds).toBe(2);
    expect(plan.duration).toBe(4);
    const limited = limitAudioPlan(plan, 1.5)!;
    expect(limited.outputSeconds).toBe(1.5);
    expect(limited.duration).toBe(3);
  });

  it('clamps a mid-window clip against the time it starts within the window', () => {
    const plan = planAudioClip(clip({ startBeat: 2 }), 120, 0)!;
    const limited = limitAudioPlan(plan, 3)!;
    expect(limited.when).toBe(1);
    expect(limited.outputSeconds).toBe(2);
    expect(limited.duration).toBe(2);
  });

  it('changes the audio signature when gain changes', () => {
    const project = emptyProject({ bars: 4 });
    const a = audioSignature(project);
    project.audioTracks.push({
      id: 'a1',
      kind: 'audio',
      name: 'vocals',
      color: '#fff',
      volume: 1,
      pan: 0,
      muted: false,
      solo: false,
      clips: [clip()],
    });
    const b = audioSignature(project);
    expect(b).not.toBe(a);
    project.audioTracks[0].clips[0].gainDb = -3;
    expect(audioSignature(project)).not.toBe(b);
  });

  it('computes waveform peaks', () => {
    const buffer = {
      getChannelData: () => new Float32Array([0, 1, -1, 0.5]),
    } as unknown as AudioBuffer;
    expect(Array.from(computePeaks(buffer, 2))).toEqual([1, 1]);
  });
});
