import { useEffect, useRef, useState } from 'react';
import {
  beatsPerBar,
  isBlackKey,
  midiToName,
  type Clip,
  type Note,
  type Project,
  type Track,
} from '../types';
import { store, useStore } from '../state/store';
import { playbackEngine } from '../audio/engine';
import {
  addNoteToClip,
  duplicateClip,
  locateClip,
  moveNote,
  quantizeClip,
  removeClip,
  removeNoteFromClip,
  transposeClip,
  updateClip,
} from '../lib/edits';
import { clamp, formatBarRange, snapBeat } from '../lib/format';
import { withAlpha } from '../lib/color';
import { uid } from '../lib/util';
import { ArrowDown, ArrowUp, Duplicate, Grid, Trash, X } from './Icons';

const PX_PER_BEAT = 72;
const ROW_HEIGHT = 16;

function PlayheadLine({ clipStart, clipLength }: { clipStart: number; clipLength: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const beat = playbackEngine.getPosition();
      const x = (beat - clipStart) * PX_PER_BEAT;
      const element = ref.current;
      if (element) {
        const visible = x >= -2 && x <= clipLength * PX_PER_BEAT + 2;
        element.style.opacity = visible ? '1' : '0';
        element.style.transform = `translate3d(${x}px, 0, 0)`;
      }
      raf = window.requestAnimationFrame(loop);
    };
    loop();
    return () => window.cancelAnimationFrame(raf);
  }, [clipStart, clipLength]);
  return <div className="roll-playhead" ref={ref} aria-hidden="true" />;
}

function PianoRollInner({ project, track, clip }: { project: Project; track: Track; clip: Clip }) {
  const { ui } = useStore();
  const bpb = beatsPerBar(project.timeSignature);
  const scrollRef = useRef<HTMLDivElement>(null);
  const keysRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    noteId: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origStart: number;
    origPitch: number;
    origDuration: number;
    moved: boolean;
  } | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);

  const pitches = clip.notes.map((note) => note.pitch);
  const minPitch = pitches.length ? Math.min(...pitches) : 60;
  const maxPitch = pitches.length ? Math.max(...pitches) : 72;
  const center = (minPitch + maxPitch) / 2;
  const low = clamp(Math.min(minPitch - 5, Math.floor(center) - 12), 21, 84);
  const high = clamp(Math.max(maxPitch + 5, Math.floor(center) + 12), low + 23, 108);
  const rows: number[] = [];
  for (let pitch = high; pitch >= low; pitch -= 1) rows.push(pitch);
  const contentHeight = rows.length * ROW_HEIGHT;
  const contentWidth = clip.length * PX_PER_BEAT + 24;
  const selectedNote = clip.notes.find((note) => note.id === selectedNoteId) ?? null;

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const centerPitch = Math.floor((high + low) / 2);
    const top = Math.max(0, (high - centerPitch - 8) * ROW_HEIGHT);
    scroller.scrollTop = top;
    if (keysRef.current) keysRef.current.style.transform = `translateY(${-top}px)`;
    // 只在切换片段时重新定位，编辑音符时不要跳
  }, [clip.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      const target = event.target as HTMLElement | null;
      if (target && /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return;
      if (!selectedNoteId) return;
      event.preventDefault();
      store.setProject(removeNoteFromClip(store.state.project, clip.id, selectedNoteId), { history: true });
      setSelectedNoteId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNoteId, clip.id]);

  const preview = (pitch: number) => {
    playbackEngine.previewNote(track.instrument, pitch, 0.35, 0.65);
  };

  const pointToGrid = (clientX: number, clientY: number) => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return { beat: 0, pitch: 60 };
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const beat = clamp(x / PX_PER_BEAT, 0, clip.length - 0.05);
    const pitch = clamp(high - Math.floor(y / ROW_HEIGHT), low, high);
    return { beat, pitch };
  };

  const handleGridPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.roll-note')) return;
    const { beat, pitch } = pointToGrid(event.clientX, event.clientY);
    const start = snapBeat(beat, 0.25);
    const duration = 0.5;
    const note: Note = {
      id: uid('n'),
      pitch,
      start: Math.min(start, clip.length - 0.25),
      duration: Math.min(duration, clip.length - start),
      velocity: 0.78,
    };
    store.setProject(addNoteToClip(store.state.project, clip.id, note), { history: true });
    setSelectedNoteId(note.id);
    preview(pitch);
  };

  const startNoteDrag = (event: React.PointerEvent<HTMLDivElement>, note: Note) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    setSelectedNoteId(note.id);
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      noteId: note.id,
      mode: event.clientX > rect.right - 7 ? 'resize' : 'move',
      startX: event.clientX,
      startY: event.clientY,
      origStart: note.start,
      origPitch: note.pitch,
      origDuration: note.duration,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onNotePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      drag.moved = true;
      store.beginHistory();
    }
    const deltaBeats = dx / PX_PER_BEAT;
    if (drag.mode === 'resize') {
      const duration = clamp(snapBeat(drag.origDuration + deltaBeats, 0.25), 0.25, clip.length - drag.origStart);
      store.setProject(moveNote(store.state.project, clip.id, drag.noteId, { duration }), { history: false });
      return;
    }
    const start = clamp(snapBeat(drag.origStart + deltaBeats, 0.25), 0, clip.length - Math.min(0.25, clip.length));
    const pitch = clamp(drag.origPitch - Math.round(dy / ROW_HEIGHT), 0, 127);
    if (pitch !== drag.origPitch) preview(pitch);
    store.setProject(moveNote(store.state.project, clip.id, drag.noteId, { start, pitch }), { history: false });
  };

  const endNoteDrag = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.moved) store.endHistory();
  };

  const quantize = () => {
    store.setProject(quantizeClip(store.state.project, clip.id, 0.25), { history: true });
    store.toast('已量化到十六分音符', 'success');
  };

  const transpose = (semitones: number) => {
    store.setProject(transposeClip(store.state.project, clip.id, semitones), { history: true });
    store.toast(`片段整体${semitones > 0 ? '升' : '降'} ${Math.abs(semitones)} 个半音`, 'success');
  };

  const duplicate = () => {
    const result = duplicateClip(store.state.project, clip.id);
    if (!result.newClipId) return;
    store.setProject(result.project, {
      history: true,
      ui: { selectedClipId: result.newClipId, selectedTrackId: track.id, showPianoRoll: true },
    });
    store.toast('已复制片段到其后', 'success');
  };

  const deleteClip = () => {
    store.setProject(removeClip(store.state.project, clip.id), {
      history: true,
      ui: { selectedClipId: null, showPianoRoll: false },
    });
    store.toast('片段已删除，可以撤销', 'info');
  };

  const chordLabels = project.chords
    .filter((chord) => chord.start < clip.start + clip.length && chord.start + chord.length > clip.start)
    .map((chord) => chord.symbol)
    .slice(0, 10);

  return (
    <section className="piano-roll">
      <div className="roll-head">
        <div className="roll-title">
          <span className="roll-color" style={{ background: track.color }} />
          <input
            className="roll-clip-name"
            value={clip.name}
            aria-label="片段名称"
            onChange={(event) => store.setProject(updateClip(store.state.project, clip.id, { name: event.target.value.slice(0, 30) }), { history: false })}
          />
          <span className="roll-meta">
            {track.name} · {formatBarRange(Math.round(clip.start / bpb) + 1, Math.max(1, Math.round(clip.length / bpb)))} ·{' '}
            {clip.notes.length} 个音符
            {chordLabels.length > 0 && <em className="roll-chords">{chordLabels.join(' · ')}</em>}
          </span>
        </div>
        <div className="roll-actions">
          <button className="roll-action" title="量化到 1/16" onClick={quantize}>
            <Grid size={14} /> 量化
          </button>
          <button className="roll-action icon-only" title="升八度" onClick={() => transpose(12)}>
            <ArrowUp size={14} />
          </button>
          <button className="roll-action icon-only" title="降八度" onClick={() => transpose(-12)}>
            <ArrowDown size={14} />
          </button>
          <button className="roll-action" title="复制片段" onClick={duplicate}>
            <Duplicate size={14} /> 复制
          </button>
          <button className="roll-action danger" title="删除片段（⌫）" onClick={deleteClip}>
            <Trash size={14} />
          </button>
          <button className="roll-action icon-only" title="关闭钢琴卷帘（Esc）" onClick={() => store.closePianoRoll()}>
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="roll-body">
        <div className="roll-keys-col">
          <div className="roll-keys" ref={keysRef}>
            {rows.map((pitch) => (
              <button
                key={pitch}
                className={`roll-key ${isBlackKey(pitch) ? 'black' : 'white'} ${pitch % 12 === 0 ? 'is-c' : ''}`}
                style={{ height: ROW_HEIGHT }}
                onClick={() => preview(pitch)}
                title={`试听 ${midiToName(pitch)}`}
              >
                {pitch % 12 === 0 || pitch === high ? midiToName(pitch) : ''}
              </button>
            ))}
          </div>
        </div>
        <div
          className="roll-scroll"
          ref={scrollRef}
          onScroll={(event) => {
            if (keysRef.current) keysRef.current.style.transform = `translateY(${-event.currentTarget.scrollTop}px)`;
          }}
        >
          <div
            className="roll-grid"
            ref={gridRef}
            style={{
              width: contentWidth,
              height: contentHeight,
              ['--bar-w' as string]: `${bpb * PX_PER_BEAT}px`,
              ['--beat-w' as string]: `${PX_PER_BEAT}px`,
            }}
            onPointerDown={handleGridPointerDown}
            onContextMenu={(event) => event.preventDefault()}
          >
            {rows.map((pitch, index) => (
              <div
                key={pitch}
                className={`roll-row ${isBlackKey(pitch) ? 'black' : 'white'}`}
                style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
              />
            ))}
            {clip.notes.map((note) => {
              const top = (high - note.pitch) * ROW_HEIGHT;
              const width = Math.max(6, note.duration * PX_PER_BEAT - 1);
              const selected = note.id === selectedNoteId;
              return (
                <div
                  key={note.id}
                  className={`roll-note ${selected ? 'is-selected' : ''}`}
                  style={{
                    left: note.start * PX_PER_BEAT,
                    top: top + 1,
                    width,
                    height: ROW_HEIGHT - 2,
                    background: `linear-gradient(180deg, ${withAlpha(track.color, 0.95)}, ${withAlpha(track.color, 0.68)})`,
                    borderColor: withAlpha(track.color, 1),
                  }}
                  title={`${midiToName(note.pitch)} · ${note.duration.toFixed(2)} 拍`}
                  onPointerDown={(event) => startNoteDrag(event, note)}
                  onPointerMove={onNotePointerMove}
                  onPointerUp={endNoteDrag}
                  onPointerCancel={endNoteDrag}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    store.setProject(removeNoteFromClip(store.state.project, clip.id, note.id), { history: true });
                    if (selectedNoteId === note.id) setSelectedNoteId(null);
                  }}
                >
                  {width > 30 && <span className="roll-note-label">{midiToName(note.pitch)}</span>}
                  <span className="roll-note-handle" />
                </div>
              );
            })}
            <PlayheadLine clipStart={clip.start} clipLength={clip.length} />
          </div>
        </div>
      </div>

      <div className="roll-foot">
        <span className="roll-hint">双击空白添加音符 · 拖动改音高/位置 · 拖右边缘改时值 · 右键删除</span>
        {selectedNote && (
          <span className="roll-velocity">
            {midiToName(selectedNote.pitch)} 力度
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.01}
              value={selectedNote.velocity}
              onPointerDown={() => store.beginHistory()}
              onChange={(event) => {
                store.setProject(moveNote(store.state.project, clip.id, selectedNote.id, { velocity: Number(event.target.value) }), {
                  history: false,
                });
              }}
              onPointerUp={() => store.endHistory()}
            />
            <b>{Math.round(selectedNote.velocity * 100)}</b>
          </span>
        )}
        {ui.showPianoRoll && <span className="roll-close-hint">Esc 收起</span>}
      </div>
    </section>
  );
}

export default function PianoRoll() {
  const { project, ui } = useStore();
  const located = locateClip(project, ui.selectedClipId);
  if (!located) return null;
  return <PianoRollInner key={located.clip.id} project={project} track={located.track} clip={located.clip} />;
}
