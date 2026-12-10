import { describe, expect, it } from 'vitest';
import { barsForAudio, buildImportedAudioTrack } from '../src/lib/audio-import';
import { emptyProject } from '../src/lib/project';

describe('audio import helpers', () => {
  it('builds a track and clip from an uploaded file', () => {
    const { track, clip } = buildImportedAudioTrack(
      'vocals.wav',
      'imports/x/vocals.wav',
      60,
      120,
    );
    expect(track.name).toBe('vocals');
    expect(track.clips).toHaveLength(1);
    expect(clip.assetId).toBe('imports/x/vocals.wav');
    expect(clip.sourceBpm).toBe(120);
    expect(clip.lengthBeats).toBe(120);
  });

  it('extends project bars to cover the audio', () => {
    const project = emptyProject({ bars: 16 });
    const { clip } = buildImportedAudioTrack('vocals.wav', 'imports/x/v.wav', 60, 120);
    expect(barsForAudio(project, clip)).toBe(30);
  });
});