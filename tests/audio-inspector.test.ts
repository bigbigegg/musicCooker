import { describe, expect, it } from 'vitest';
import { audioClipLimits, createAudioClip } from '../src/lib/audio-project';

describe('audio clip limits', () => {
  it('derives max offset and max fade from the clip', () => {
    const clip = createAudioClip({
      name: 'vocals',
      assetId: 'imports/x/v.wav',
      duration: 10,
      bpm: 120,
    });
    clip.lengthBeats = 16;
    const limits = audioClipLimits(clip, 120);
    expect(limits.maxOffset).toBeCloseTo(9.95, 5);
    expect(limits.maxFade).toBeCloseTo(8, 5);
  });
});
