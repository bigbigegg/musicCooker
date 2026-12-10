import { describe, expect, it } from 'vitest';
import {
  addAudioTrack,
  audioClipLimits,
  clampAudioFades,
  createAudioClip,
  createAudioTrack,
  updateAudioClip,
} from '../src/lib/audio-project';
import { emptyProject } from '../src/lib/project';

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

  it('floors maxOffset for very short sources', () => {
    const clip = createAudioClip({
      name: 'short',
      assetId: 'imports/x/s.wav',
      duration: 10,
      bpm: 120,
    });
    clip.sourceDuration = 0.02;
    expect(audioClipLimits(clip, 120).maxOffset).toBe(0);
  });

  it('clamps fades when a clip is shortened', () => {
    const track = createAudioTrack('vocals');
    const clip = createAudioClip({
      name: 'vocals.wav',
      assetId: 'imports/x/v.wav',
      duration: 8,
      bpm: 120,
    });
    clip.lengthBeats = 16;
    clip.fadeIn = 8;
    clip.fadeOut = 8;
    track.clips.push(clip);
    let project = emptyProject({ bpm: 120 });
    project = addAudioTrack(project, track);

    const next = updateAudioClip(project, clip.id, { lengthBeats: 4 });
    const updated = next.audioTracks[0].clips[0];
    expect(updated.fadeIn).toBeCloseTo(2, 5);
    expect(updated.fadeOut).toBeCloseTo(2, 5);
  });

  it('clamps fades when the project tempo increases', () => {
    const track = createAudioTrack('vocals');
    const clip = createAudioClip({
      name: 'vocals.wav',
      assetId: 'imports/x/v.wav',
      duration: 8,
      bpm: 120,
    });
    clip.lengthBeats = 16;
    clip.fadeIn = 8;
    clip.fadeOut = 8;
    track.clips.push(clip);
    let project = addAudioTrack(emptyProject(), track);

    const faster = clampAudioFades({ ...project, bpm: 240 });
    expect(faster.audioTracks[0].clips[0].fadeIn).toBeCloseTo(4, 5);
    expect(faster.audioTracks[0].clips[0].fadeOut).toBeCloseTo(4, 5);
  });
});
