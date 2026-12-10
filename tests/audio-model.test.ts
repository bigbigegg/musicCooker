import { describe, expect, it } from 'vitest';
import { emptyProject, ensureProjectShape } from '../src/lib/project';
import { totalBeats, type Project } from '../src/types';
import { sanitizeAudioClip, sanitizeAudioTrack } from '../src/lib/audio-project';

describe('audio project model', () => {
  it('creates v2 projects with an empty audioTracks array', () => {
    const project = emptyProject();
    expect(project.version).toBe(2);
    expect(project.audioTracks).toEqual([]);
  });

  it('migrates a v1 project shape', () => {
    const raw = { ...emptyProject(), version: 1 } as Record<string, unknown>;
    delete raw.audioTracks;
    const shaped = ensureProjectShape(raw as unknown as Project);
    expect(shaped.version).toBe(2);
    expect(shaped.audioTracks).toEqual([]);
  });

  it('counts audio clips in totalBeats', () => {
    const project = emptyProject({ bars: 4 });
    project.audioTracks.push({
      id: 'a1',
      kind: 'audio',
      name: 'vocals',
      color: '#f472b6',
      volume: 1,
      pan: 0,
      muted: false,
      solo: false,
      clips: [
        {
          id: 'c1',
          name: 'vocals',
          assetId: 'imports/x/vocals.wav',
          startBeat: 8,
          lengthBeats: 20,
          offsetSeconds: 0,
          sourceDuration: 30,
          sourceBpm: 90,
          gainDb: 0,
          fadeIn: 0,
          fadeOut: 0,
        },
      ],
    });
    expect(totalBeats(project)).toBe(28);
  });

  it('sanitizes invalid audio clips and clamps offsets', () => {
    const clip = sanitizeAudioClip(
      {
        id: 'c1',
        assetId: 'imports/x/v.wav',
        startBeat: -2,
        lengthBeats: 0,
        sourceDuration: 10,
        sourceBpm: 0,
        offsetSeconds: 99,
        gainDb: 100,
        fadeIn: -1,
        fadeOut: -1,
      },
      90,
    );
    expect(clip).not.toBeNull();
    expect(clip!.startBeat).toBe(0);
    expect(clip!.lengthBeats).toBeGreaterThan(0);
    expect(clip!.sourceBpm).toBe(90);
    expect(clip!.offsetSeconds).toBeLessThanOrEqual(9.95);
    expect(clip!.gainDb).toBe(12);
    expect(clip!.fadeIn).toBe(0);
  });

  it('sanitizes audio tracks and drops invalid clips', () => {
    const track = sanitizeAudioTrack(
      {
        id: 'a1',
        name: 'guitar',
        volume: 9,
        pan: -4,
        clips: [{ id: '', assetId: '' }, { id: 'c1', assetId: 'imports/x/g.wav', sourceDuration: 5, sourceBpm: 120 }],
      } as never,
      120,
    );
    expect(track).not.toBeNull();
    expect(track!.kind).toBe('audio');
    expect(track!.volume).toBe(1.3);
    expect(track!.pan).toBe(-1);
    expect(track!.clips).toHaveLength(1);
  });
});