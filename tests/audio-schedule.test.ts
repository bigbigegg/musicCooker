import { describe, expect, it } from 'vitest';
import { adjustAudioPlan, audioSignature, planAudioClip } from '../src/audio/audio-schedule';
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

  it('clamps fades to the remaining output', () => {
    const plan = planAudioClip(clip({ fadeIn: 2, fadeOut: 2 }), 120, 3);
    expect(plan?.fadeIn).toBe(2);
    expect(plan?.fadeOut).toBe(0.5);
  });

  it('adjusts a plan when the buffer loads late', () => {
    const base = planAudioClip(clip(), 120, 0)!;
    const adjusted = adjustAudioPlan(base, 1);
    expect(adjusted?.offset).toBe(1);
    expect(adjusted?.duration).toBe(3);
    expect(adjusted?.outputSeconds).toBe(3);
    expect(adjustAudioPlan(base, 9)).toBeNull();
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