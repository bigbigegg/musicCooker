import { describe, expect, it } from 'vitest';
import { createClip, createTrack, emptyProject } from '../src/lib/project';
import { createAudioClip, createAudioTrack, updateAudioClip } from '../src/lib/audio-project';
import { locateAnyClip, removeAnyClip } from '../src/lib/edits';

function makeProject() {
  const project = emptyProject({ bars: 8 });
  const track = createAudioTrack('vocals');
  const clip = createAudioClip({
    name: 'vocals',
    assetId: 'imports/x/vocals.wav',
    duration: 10,
    bpm: 120,
  });
  track.clips.push(clip);
  project.audioTracks.push(track);

  const midiTrack = createTrack('piano');
  const midiClip = createClip(0, 4, [], 'MIDI 片段');
  midiTrack.clips.push(midiClip);
  project.tracks.push(midiTrack);

  return { project, track, clip, midiTrack, midiClip };
}

describe('audio selection and deletion', () => {
  it('locates audio clips', () => {
    const { project, track, clip } = makeProject();
    const located = locateAnyClip(project, clip.id);
    expect(located?.kind).toBe('audio');
    expect(located?.track.id).toBe(track.id);
    expect(located?.clip.id).toBe(clip.id);
  });

  it('updates audio clip fields', () => {
    const { project, clip } = makeProject();
    const next = updateAudioClip(project, clip.id, { gainDb: -3, fadeIn: 0.5 });
    const located = locateAnyClip(next, clip.id);
    expect(located?.kind).toBe('audio');
    if (located?.kind === 'audio') {
      expect(located.clip.gainDb).toBe(-3);
      expect(located.clip.fadeIn).toBe(0.5);
    }
  });

  it('removes audio clips without touching MIDI clips', () => {
    const { project, clip, midiClip } = makeProject();
    const next = removeAnyClip(project, clip.id);
    expect(locateAnyClip(next, clip.id)).toBeNull();
    expect(next.audioTracks[0].clips).toHaveLength(0);
    expect(next.tracks[0].clips).toHaveLength(1);
    expect(next.tracks[0].clips[0].id).toBe(midiClip.id);
  });
});
