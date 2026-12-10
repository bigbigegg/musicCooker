import type { AudioClip, AudioTrack, Project } from '../types';
import { beatsPerBar } from '../types';
import { createAudioClip, createAudioTrack } from './audio-project';

export async function uploadAudioFile(
  file: File,
): Promise<{ assetId: string; duration: number }> {
  const response = await fetch(
    `/api/assets/import?filename=${encodeURIComponent(file.name)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    },
  );
  if (!response.ok) throw new Error(`上传失败：${response.status}`);
  const data = (await response.json()) as { assetId?: string };
  if (!data.assetId) throw new Error('服务端没有返回 assetId');

  const ctx = new AudioContext();
  try {
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    return { assetId: data.assetId, duration: buffer.duration };
  } finally {
    await ctx.close();
  }
}

export function buildImportedAudioTrack(
  fileName: string,
  assetId: string,
  duration: number,
  bpm: number,
): { track: AudioTrack; clip: AudioClip } {
  const name = fileName.replace(/\.[^.]+$/, '') || '音频轨';
  const track = createAudioTrack(name, { color: '#9ca3af' });
  const clip = createAudioClip({ name: fileName, assetId, duration, bpm });
  track.clips.push(clip);
  return { track, clip };
}

export function barsForAudio(project: Project, clip: AudioClip): number {
  const bpb = beatsPerBar(project.timeSignature);
  return Math.max(project.bars, Math.ceil((clip.startBeat + clip.lengthBeats) / bpb));
}
