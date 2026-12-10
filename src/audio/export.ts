/** WAV 编码与离线渲染 —— 导出的音频与实时播放使用完全相同的合成器。 */

import type { Project } from '../types';
import { beatsPerBar, INSTRUMENTS, totalBeats } from '../types';
import { connectAudioPlan, planAudioClip } from './audio-schedule';
import { decodeAsset } from './assets';
import { createMasterChain, createSession, createTrackBus, trackAudible } from './graph';
import { createVoiceKit, playVoice } from './voices';

export function encodeWav(buffer: AudioBuffer): ArrayBuffer {
  const channels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const frames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = channels * bytesPerSample;
  const dataSize = frames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channelData: Float32Array[] = [];
  for (let channel = 0; channel < channels; channel += 1) {
    channelData.push(buffer.getChannelData(channel));
  }

  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channelData[channel][frame]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return arrayBuffer;
}

export function exportSampleRate(project: Project): number {
  return (project.audioTracks ?? []).some((track) => track.clips.length > 0) ? 48000 : 44100;
}

export async function renderProjectToBuffer(
  project: Project,
  sampleRate = exportSampleRate(project),
  onWarning?: (message: string) => void,
): Promise<AudioBuffer> {
  const bpb = beatsPerBar(project.timeSignature);
  const secondsPerBeat = 60 / project.bpm;
  const beats = Math.max(totalBeats(project), bpb * 1);
  const seconds = beats * secondsPerBeat + 4;
  const frames = Math.ceil(seconds * sampleRate);
  const offline = new OfflineAudioContext(2, frames, sampleRate);
  const masterChain = createMasterChain(offline, offline.destination);
  const session = createSession(offline, masterChain.master);
  const kit = createVoiceKit(offline);
  const allTracks = [...project.tracks, ...(project.audioTracks ?? [])];
  const anySolo = allTracks.some((track) => track.solo);
  const buses = new Map<string, ReturnType<typeof createTrackBus>>();

  for (const track of project.tracks) {
    const meta = INSTRUMENTS[track.instrument];
    const bus = createTrackBus(offline, session, {
      volume: trackAudible(track, anySolo) ? track.volume : 0,
      pan: track.pan,
      reverb: meta.reverb,
    });
    buses.set(track.id, bus);
  }

  for (const track of project.audioTracks ?? []) {
    const bus = createTrackBus(offline, session, {
      volume: trackAudible(track, anySolo) ? track.volume : 0,
      pan: track.pan,
      reverb: 0,
    });
    buses.set(track.id, bus);
  }

  for (const track of project.tracks) {
    const bus = buses.get(track.id);
    if (!bus) continue;
    for (const clip of track.clips) {
      for (const note of clip.notes) {
        const start = (clip.start + note.start) * secondsPerBeat;
        if (start < 0) continue;
        playVoice(
          kit,
          bus.input,
          track.instrument,
          note.pitch,
          start,
          Math.max(0.05, note.duration * secondsPerBeat),
          note.velocity,
        );
      }
    }
  }

  await Promise.all(
    (project.audioTracks ?? []).flatMap((track) =>
      track.clips.map(async (clip) => {
        if (!trackAudible(track, anySolo)) return;
        const bus = buses.get(track.id);
        const plan = planAudioClip(clip, project.bpm, 0);
        if (!bus || !plan) return;
        try {
          const buffer = await decodeAsset(offline, clip.assetId);
          connectAudioPlan(offline, bus.input, buffer, plan, plan.when);
        } catch (error) {
          const message = `导出时跳过缺失音频：${clip.assetId}`;
          console.warn(`[export] ${message}`, error);
          onWarning?.(message);
        }
      }),
    ),
  );

  return offline.startRendering();
}

export async function renderProjectToWav(
  project: Project,
  onWarning?: (message: string) => void,
): Promise<Blob> {
  const buffer = await renderProjectToBuffer(project, exportSampleRate(project), onWarning);
  return new Blob([encodeWav(buffer)], { type: 'audio/wav' });
}
