import { afterEach, describe, expect, it, vi } from 'vitest';
import { barsForAudio, buildImportedAudioTrack, uploadAudioFile } from '../src/lib/audio-import';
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

afterEach(() => vi.unstubAllGlobals());

function audioFile(name = 'vocals.wav') {
  return new File([new Uint8Array([1, 2, 3, 4])], name, { type: 'audio/wav' });
}

function stubUpload(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
}

class FakeAudioContext {
  async decodeAudioData() {
    return { duration: 1.5 };
  }
  async close() {}
}

describe('uploadAudioFile', () => {
  it('returns the asset id and decoded duration', async () => {
    stubUpload(200, { assetId: 'imports/x/vocals.wav' });
    vi.stubGlobal('AudioContext', FakeAudioContext);
    await expect(uploadAudioFile(audioFile())).resolves.toEqual({
      assetId: 'imports/x/vocals.wav',
      duration: 1.5,
    });
  });

  it('rejects on a non-ok upload response', async () => {
    stubUpload(500, {});
    await expect(uploadAudioFile(audioFile())).rejects.toThrow('上传失败：500');
  });

  it('rejects when the server omits assetId', async () => {
    stubUpload(200, {});
    await expect(uploadAudioFile(audioFile())).rejects.toThrow('服务端没有返回 assetId');
  });

  it('rejects and closes the context when decoding fails', async () => {
    stubUpload(200, { assetId: 'imports/x/v.wav' });
    const close = vi.fn(async () => {});
    vi.stubGlobal(
      'AudioContext',
      class {
        async decodeAudioData() {
          throw new Error('bad audio');
        }
        close = close;
      },
    );
    await expect(uploadAudioFile(audioFile())).rejects.toThrow('bad audio');
    expect(close).toHaveBeenCalled();
  });
});
