import type { AudioClip, AudioTrack, Project } from '../types';
import { clamp, uid } from './util';

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function touch(project: Project, patch: Partial<Project>): Project {
  return { ...project, ...patch, updatedAt: Date.now() };
}

export function audioClipEndBeat(clip: AudioClip): number {
  return clip.startBeat + clip.lengthBeats;
}

export function audioClipLimits(
  clip: AudioClip,
  projectBpm: number,
): { maxOffset: number; maxFade: number } {
  return {
    maxOffset: Math.max(0, clip.sourceDuration - 0.05),
    maxFade: Math.max(0, (clip.lengthBeats * 60) / projectBpm),
  };
}

export function sanitizeAudioClip(
  raw: Partial<AudioClip> | null | undefined,
  fallbackBpm: number,
): AudioClip | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.assetId !== 'string' || !raw.assetId) return null;

  const rawBpm = finite(raw.sourceBpm, fallbackBpm);
  const sourceBpm = rawBpm > 0 ? Math.max(20, rawBpm) : fallbackBpm;
  const sourceDuration = Math.max(0.05, finite(raw.sourceDuration, 0.05));
  const startBeat = Math.max(0, finite(raw.startBeat, 0));
  const defaultLength = (sourceDuration * sourceBpm) / 60;
  const lengthBeats = Math.max(0.05, finite(raw.lengthBeats, defaultLength));
  const offsetSeconds = clamp(finite(raw.offsetSeconds, 0), 0, Math.max(0, sourceDuration - 0.05));

  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name ? raw.name : '音频片段',
    assetId: raw.assetId,
    startBeat,
    lengthBeats,
    offsetSeconds,
    sourceDuration,
    sourceBpm,
    gainDb: clamp(finite(raw.gainDb, 0), -60, 12),
    fadeIn: Math.max(0, finite(raw.fadeIn, 0)),
    fadeOut: Math.max(0, finite(raw.fadeOut, 0)),
  };
}

export function sanitizeAudioTrack(
  raw: Partial<AudioTrack> | null | undefined,
  fallbackBpm: number,
): AudioTrack | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const clips = Array.isArray(raw.clips)
    ? raw.clips
        .map((clip) => sanitizeAudioClip(clip, fallbackBpm))
        .filter((clip): clip is AudioClip => clip !== null)
    : [];
  return {
    id: raw.id,
    kind: 'audio',
    name: typeof raw.name === 'string' && raw.name ? raw.name : '音频轨',
    color: typeof raw.color === 'string' && raw.color ? raw.color : '#9ca3af',
    volume: clamp(finite(raw.volume, 1), 0, 1.3),
    pan: clamp(finite(raw.pan, 0), -1, 1),
    muted: Boolean(raw.muted),
    solo: Boolean(raw.solo),
    clips,
  };
}

export function cloneAudioTracks(tracks: AudioTrack[]): AudioTrack[] {
  return tracks.map((track) => ({
    ...track,
    clips: track.clips.map((clip) => ({ ...clip })),
  }));
}

export function createAudioTrack(name: string, options: Partial<AudioTrack> = {}): AudioTrack {
  return {
    id: uid('atrk'),
    kind: 'audio',
    name: name || '音频轨',
    color: '#9ca3af',
    volume: 1,
    pan: 0,
    muted: false,
    solo: false,
    clips: [],
    ...options,
  };
}

export function createAudioClip(input: {
  name: string;
  assetId: string;
  duration: number;
  bpm: number;
  startBeat?: number;
}): AudioClip {
  const lengthBeats = (Math.max(0.05, input.duration) * input.bpm) / 60;
  return {
    id: uid('aclip'),
    name: input.name || '音频片段',
    assetId: input.assetId,
    startBeat: input.startBeat ?? 0,
    lengthBeats,
    offsetSeconds: 0,
    sourceDuration: Math.max(0.05, input.duration),
    sourceBpm: input.bpm,
    gainDb: 0,
    fadeIn: 0,
    fadeOut: 0,
  };
}

export function findAudioClip(
  project: Project,
  clipId: string,
): { track: AudioTrack; clip: AudioClip } | null {
  for (const track of project.audioTracks ?? []) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

export function addAudioTrack(project: Project, track: AudioTrack): Project {
  return touch(project, { audioTracks: [...(project.audioTracks ?? []), track] });
}

export function updateAudioTrack(
  project: Project,
  trackId: string,
  patch: Partial<AudioTrack>,
): Project {
  return touch(project, {
    audioTracks: (project.audioTracks ?? []).map((track) =>
      track.id === trackId ? { ...track, ...patch } : track,
    ),
  });
}

export function clampAudioFades(project: Project): Project {
  let changed = false;
  const audioTracks = (project.audioTracks ?? []).map((track) => ({
    ...track,
    clips: track.clips.map((clip) => {
      const maxFade = Math.max(0, (clip.lengthBeats * 60) / project.bpm);
      const fadeIn = Math.min(clip.fadeIn, maxFade);
      const fadeOut = Math.min(clip.fadeOut, maxFade);
      if (fadeIn === clip.fadeIn && fadeOut === clip.fadeOut) return clip;
      changed = true;
      return { ...clip, fadeIn, fadeOut };
    }),
  }));
  return changed ? touch(project, { audioTracks }) : project;
}

export function updateAudioClip(
  project: Project,
  clipId: string,
  patch: Partial<AudioClip>,
): Project {
  return clampAudioFades(
    touch(project, {
      audioTracks: (project.audioTracks ?? []).map((track) => ({
        ...track,
        clips: track.clips.map((clip) => (clip.id === clipId ? { ...clip, ...patch } : clip)),
      })),
    }),
  );
}

export function removeAudioTrack(project: Project, trackId: string): Project {
  return touch(project, {
    audioTracks: (project.audioTracks ?? []).filter((track) => track.id !== trackId),
  });
}

export function removeAudioClip(project: Project, clipId: string): Project {
  return touch(project, {
    audioTracks: (project.audioTracks ?? []).map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => clip.id !== clipId),
    })),
  });
}
