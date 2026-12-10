import type { AudioClip, AudioTrack, Clip, Note, Project, Track } from '../types';
import { beatsPerBar } from '../types';
import { findAudioClip, removeAudioClip } from './audio-project';
import { parseChord } from './theory';
import { uid } from './util';
import { createChord } from './project';

export function withProject(project: Project, patch: Partial<Project>): Project {
  return { ...project, ...patch, updatedAt: Date.now() };
}

export function locateClip(project: Project, clipId: string | null): { track: Track; clip: Clip } | null {
  if (!clipId) return null;
  for (const track of project.tracks) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

export function updateTrack(project: Project, trackId: string, patch: Partial<Track>): Project {
  return withProject(project, {
    tracks: project.tracks.map((track) => (track.id === trackId ? { ...track, ...patch } : track)),
  });
}

export function updateClip(project: Project, clipId: string, patch: Partial<Clip>): Project {
  return withProject(project, {
    tracks: project.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => (clip.id === clipId ? { ...clip, ...patch } : clip)),
    })),
  });
}

export function updateClipNotes(project: Project, clipId: string, notes: Note[]): Project {
  return updateClip(project, clipId, { notes });
}

export function addNoteToClip(project: Project, clipId: string, note: Note): Project {
  const located = locateClip(project, clipId);
  if (!located) return project;
  const sorted = [...located.clip.notes, note].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return updateClip(project, clipId, { notes: sorted });
}

export function removeNoteFromClip(project: Project, clipId: string, noteId: string): Project {
  const located = locateClip(project, clipId);
  if (!located) return project;
  return updateClip(project, clipId, { notes: located.clip.notes.filter((note) => note.id !== noteId) });
}

export function moveNote(
  project: Project,
  clipId: string,
  noteId: string,
  patch: Partial<Pick<Note, 'pitch' | 'start' | 'duration' | 'velocity'>>,
): Project {
  const located = locateClip(project, clipId);
  if (!located) return project;
  return updateClip(project, clipId, {
    notes: located.clip.notes.map((note) => (note.id === noteId ? { ...note, ...patch } : note)),
  });
}

export function addTrack(project: Project, track: Track): Project {
  return withProject(project, { tracks: [...project.tracks, track] });
}

export function removeTrack(project: Project, trackId: string): Project {
  return withProject(project, { tracks: project.tracks.filter((track) => track.id !== trackId) });
}

export function addClip(project: Project, trackId: string, clip: Clip): Project {
  return withProject(project, {
    tracks: project.tracks.map((track) =>
      track.id === trackId ? { ...track, clips: [...track.clips, clip].sort((a, b) => a.start - b.start) } : track,
    ),
  });
}

export function setChordAtBar(project: Project, bar: number, symbol: string | null): Project {
  const bpb = beatsPerBar(project.timeSignature);
  const start = (bar - 1) * bpb;
  const end = start + bpb;
  const remaining = project.chords.filter(
    (chord) => !(chord.start < end - 1e-6 && chord.start + chord.length > start + 1e-6),
  );
  const chords = [...remaining];
  if (symbol && parseChord(symbol)) {
    chords.push(createChord(start, bpb, parseChord(symbol)!.symbol));
  }
  chords.sort((a, b) => a.start - b.start);
  return withProject(project, { chords });
}

export function setChordSpan(project: Project, startBar: number, symbols: string[]): Project {
  let next = project;
  symbols.forEach((symbol, index) => {
    next = setChordAtBar(next, startBar + index, symbol);
  });
  return next;
}

export function transposeNotes(notes: Note[], semitones: number): Note[] {
  return notes.map((note) => ({ ...note, pitch: Math.max(0, Math.min(127, note.pitch + semitones)) }));
}

export function transposeClip(project: Project, clipId: string, semitones: number): Project {
  const located = locateClip(project, clipId);
  if (!located) return project;
  return updateClip(project, clipId, { notes: transposeNotes(located.clip.notes, semitones) });
}

export function quantizeClip(project: Project, clipId: string, grid: number): Project {
  const located = locateClip(project, clipId);
  if (!located) return project;
  const notes = located.clip.notes.map((note) => {
    const start = Math.round(note.start / grid) * grid;
    const duration = Math.max(grid, Math.round(note.duration / grid) * grid);
    const clampedStart = Math.max(0, Math.min(start, located.clip.length - grid));
    return {
      ...note,
      start: clampedStart,
      duration: Math.max(0.05, Math.min(duration, located.clip.length - clampedStart)),
    };
  });
  return updateClip(project, clipId, { notes });
}

export function duplicateClip(project: Project, clipId: string): { project: Project; newClipId: string | null } {
  const located = locateClip(project, clipId);
  if (!located) return { project, newClipId: null };
  const bpb = beatsPerBar(project.timeSignature);
  const start = located.clip.start + located.clip.length;
  const newClip: Clip = {
    ...located.clip,
    id: uid('clip'),
    start,
    notes: located.clip.notes.map((note) => ({ ...note, id: uid('n') })),
  };
  const requiredBars = Math.ceil((start + newClip.length) / bpb);
  const base = requiredBars > project.bars ? withProject(project, { bars: requiredBars }) : project;
  return { project: addClip(base, located.track.id, newClip), newClipId: newClip.id };
}

export function addEmptyClip(project: Project, trackId: string, startBar: number, bars: number): { project: Project; clipId: string } | null {
  const track = project.tracks.find((item) => item.id === trackId);
  if (!track) return null;
  const bpb = beatsPerBar(project.timeSignature);
  const clip: Clip = {
    id: uid('clip'),
    name: '新片段',
    start: (startBar - 1) * bpb,
    length: bars * bpb,
    notes: [],
  };
  return { project: addClip(project, trackId, clip), clipId: clip.id };
}

export function removeClip(project: Project, clipId: string): Project {
  return withProject(project, {
    tracks: project.tracks.map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => clip.id !== clipId),
    })),
  });
}

export type LocatedClip =
  | { kind: 'midi'; track: Track; clip: Clip }
  | { kind: 'audio'; track: AudioTrack; clip: AudioClip };

export function locateAnyClip(project: Project, clipId: string | null): LocatedClip | null {
  if (!clipId) return null;
  for (const track of project.tracks) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { kind: 'midi', track, clip };
  }
  const audio = findAudioClip(project, clipId);
  return audio ? { kind: 'audio', track: audio.track, clip: audio.clip } : null;
}

export function removeAnyClip(project: Project, clipId: string): Project {
  const located = locateAnyClip(project, clipId);
  if (!located) return project;
  return located.kind === 'audio' ? removeAudioClip(project, clipId) : removeClip(project, clipId);
}
