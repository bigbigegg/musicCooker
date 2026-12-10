import { describe, expect, it } from 'vitest';
import { exportSampleRate } from '../src/audio/export';
import { createAudioClip, createAudioTrack } from '../src/lib/audio-project';
import { emptyProject } from '../src/lib/project';

describe('export sample rate', () => {
  it('uses 44.1kHz without audio tracks', () => {
    expect(exportSampleRate(emptyProject())).toBe(44100);
  });

  it('uses 48kHz when an audio clip exists', () => {
    const project = emptyProject();
    const track = createAudioTrack('vocals');
    track.clips.push(
      createAudioClip({ name: 'vocals', assetId: 'imports/x/v.wav', duration: 10, bpm: 120 }),
    );
    project.audioTracks.push(track);
    expect(exportSampleRate(project)).toBe(48000);
  });
});