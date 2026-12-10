import { INSTRUMENTS, MAX_BARS, type InstrumentId, type Project, type Track, type Clip } from '../types';
import { ensureProjectShape } from '../lib/project';

const PROJECT_KEY = 'musiccooker.project.v1';
const SNAPSHOT_KEY = 'musiccooker.backup.v1';

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidTimeSignature(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isFiniteNumber(value[0]) &&
    isFiniteNumber(value[1]) &&
    value[0] > 0 &&
    value[1] > 0
  );
}

function looksLikeProject(value: unknown): value is Project {
  if (!value || typeof value !== 'object') return false;
  const project = value as Partial<Project>;
  return (
    (project.version === 1 || project.version === 2) &&
    isFiniteNumber(project.bpm) &&
    isFiniteNumber(project.bars) &&
    Array.isArray(project.tracks) &&
    Array.isArray(project.chords) &&
    typeof project.keyRoot === 'string' &&
    (project.keyMode === 'major' || project.keyMode === 'minor') &&
    Array.isArray(project.timeSignature)
  );
}

function sanitizeTrack(track: Partial<Track>): Track | null {
  if (!track || typeof track !== 'object' || !track.id) return null;
  const clips: Clip[] = Array.isArray(track.clips)
    ? track.clips
        .filter((clip) => clip && typeof clip.id === 'string' && isFiniteNumber(clip.start) && isFiniteNumber(clip.length))
        .map((clip) => ({
          id: clip.id,
          name: typeof clip.name === 'string' ? clip.name : '片段',
          start: Math.max(0, clip.start),
          length: Math.max(0.25, clip.length),
          notes: Array.isArray(clip.notes)
            ? clip.notes
                .filter(
                  (note) =>
                    note &&
                    isFiniteNumber(note.pitch) &&
                    isFiniteNumber(note.start) &&
                    isFiniteNumber(note.duration),
                )
                .map((note) => ({
                  id: typeof note.id === 'string' ? note.id : `n_${Math.random().toString(36).slice(2)}`,
                  pitch: note.pitch,
                  start: note.start,
                  duration: note.duration,
                  velocity: isFiniteNumber(note.velocity) ? note.velocity : 0.75,
                }))
            : [],
        }))
    : [];
  const instrument =
    typeof track.instrument === 'string' && track.instrument in INSTRUMENTS
      ? (track.instrument as InstrumentId)
      : 'piano';
  return {
    id: track.id,
    name: typeof track.name === 'string' ? track.name : '音轨',
    instrument,
    color: typeof track.color === 'string' ? track.color : '#f3c078',
    volume: isFiniteNumber(track.volume) ? track.volume : 0.8,
    pan: isFiniteNumber(track.pan) ? track.pan : 0,
    muted: Boolean(track.muted),
    solo: Boolean(track.solo),
    clips,
  };
}

export function loadProject(): Project | null {
  try {
    const raw = localStorage.getItem(PROJECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!looksLikeProject(parsed)) return null;
    const project: Project = {
      ...parsed,
      version: 2,
      audioTracks: Array.isArray(parsed.audioTracks) ? parsed.audioTracks : [],
      bpm: Math.max(40, Math.min(220, isFiniteNumber(parsed.bpm) ? parsed.bpm : 90)),
      bars: Math.max(1, Math.min(MAX_BARS, isFiniteNumber(parsed.bars) ? parsed.bars : 16)),
      timeSignature: isValidTimeSignature(parsed.timeSignature) ? parsed.timeSignature : [4, 4],
      tracks: parsed.tracks.map(sanitizeTrack).filter((track): track is Track => track !== null),
      chords: parsed.chords.filter((chord) => chord && typeof chord.symbol === 'string' && isFiniteNumber(chord.start)),
      sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      style: typeof parsed.style === 'string' ? parsed.style : 'custom',
      name: typeof parsed.name === 'string' ? parsed.name : '未命名作品',
    };
    return ensureProjectShape(project);
  } catch {
    return null;
  }
}

export function saveProject(project: Project): void {
  try {
    const serialized = JSON.stringify(project);
    localStorage.setItem(PROJECT_KEY, serialized);
  } catch {
    /* 容量超限或隐私模式 */
  }
}

export function backupProject(project: Project): void {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(project));
  } catch {
    /* ignore */
  }
}

export function loadBackup(): Project | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return looksLikeProject(parsed) ? ensureProjectShape(parsed) : null;
  } catch {
    return null;
  }
}

export function clearSavedProject(): void {
  try {
    localStorage.removeItem(PROJECT_KEY);
    localStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    /* ignore */
  }
}

export function exportProjectFile(project: Project): void {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${project.name || 'musiccooker'}.musiccooker.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function importProjectFile(file: File): Promise<Project> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  if (!looksLikeProject(parsed)) throw new Error('不是有效的 MusicCooker 工程文件');
  return ensureProjectShape({
    ...parsed,
    tracks: parsed.tracks.map(sanitizeTrack).filter((track): track is Track => track !== null),
  });
}
