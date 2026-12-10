import { useEffect, useRef, useState } from 'react';
import {
  beatsPerBar,
  INSTRUMENTS,
  INSTRUMENT_ORDER,
  projectBeats,
  totalBeats,
  type Clip,
  type InstrumentId,
  type Track,
} from '../types';
import { store, useStore } from '../state/store';
import { playbackEngine } from '../audio/engine';
import TrackHeader from './TrackHeader';
import AudioTrackHeader from './AudioTrackHeader';
import AudioClipView from './AudioClipView';
import { addEmptyClip, addTrack, setChordAtBar, updateClip } from '../lib/edits';
import { createTrack } from '../lib/project';
import { parseChord } from '../lib/theory';
import { clamp, formatBarRange, snapBeat } from '../lib/format';
import { withAlpha } from '../lib/color';
import { Plus } from './Icons';

function Playhead({ zoom, scrollRef }: { zoom: number; scrollRef: React.RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = -1;
    const loop = () => {
      const beat = playbackEngine.getPosition();
      if (Math.abs(beat - last) > 0.0005) {
        last = beat;
        if (ref.current) ref.current.style.transform = `translate3d(${beat * zoom}px, 0, 0)`;
        const viewport = scrollRef.current;
        if (viewport && playbackEngine.isPlaying) {
          const x = beat * zoom;
          const left = viewport.scrollLeft;
          const width = viewport.clientWidth;
          if (x < left + 24 || x > left + width - 80) {
            viewport.scrollLeft = Math.max(0, x - width * 0.3);
          }
        }
      }
      raf = window.requestAnimationFrame(loop);
    };
    loop();
    return () => window.cancelAnimationFrame(raf);
  }, [zoom, scrollRef]);
  return (
    <div className="playhead" ref={ref} aria-hidden="true">
      <span className="playhead-cap" />
    </div>
  );
}

function ClipView({
  track,
  clip,
  selected,
  zoom,
  bpb,
  maxBeats,
}: {
  track: Track;
  clip: Clip;
  selected: boolean;
  zoom: number;
  bpb: number;
  maxBeats: number;
}) {
  useStore();
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    origStart: number;
    origLength: number;
    mode: 'move' | 'resize';
    moved: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const pitches = clip.notes.map((note) => note.pitch);
  const minPitch = pitches.length ? Math.min(...pitches) : 48;
  const maxPitch = pitches.length ? Math.max(...pitches) : 72;
  const span = Math.max(6, maxPitch - minPitch);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    store.select(track.id, clip.id, false);
    const rect = event.currentTarget.getBoundingClientRect();
    const mode = event.clientX > rect.right - 14 ? 'resize' : 'move';
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      origStart: clip.start,
      origLength: clip.length,
      mode,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const deltaX = event.clientX - drag.startX;
    if (!drag.moved) {
      if (Math.abs(deltaX) < 4) return;
      drag.moved = true;
      setDragging(true);
      store.beginHistory();
    }
    const delta = deltaX / zoom;
    if (drag.mode === 'move') {
      const start = clamp(snapBeat(drag.origStart + delta, 0.25), 0, Math.max(0, maxBeats - drag.origLength));
      store.setProject(updateClip(store.state.project, clip.id, { start }), { history: false });
    } else {
      const length = clamp(snapBeat(drag.origLength + delta, 0.25), 0.5, Math.max(1, maxBeats - drag.origStart));
      store.setProject(updateClip(store.state.project, clip.id, { length }), { history: false });
    }
  };

  const onPointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (drag?.moved) store.endHistory();
  };

  const barLabel = formatBarRange(Math.round(clip.start / bpb) + 1, Math.max(1, Math.round(clip.length / bpb)));

  return (
    <div
      className={`clip ${selected ? 'is-selected' : ''} ${dragging ? 'is-dragging' : ''}`}
      style={{
        left: clip.start * zoom,
        width: Math.max(18, clip.length * zoom),
        background: `linear-gradient(180deg, ${withAlpha(track.color, 0.24)}, ${withAlpha(track.color, 0.09)})`,
        borderColor: withAlpha(track.color, selected ? 0.9 : 0.45),
      }}
      title={`${clip.name} · ${clip.notes.length} 个音符（双击编辑）`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(event) => {
        event.stopPropagation();
        store.openClip(track.id, clip.id);
      }}
    >
      <div className="clip-top" style={{ color: track.color }}>
        <span className="clip-name">{clip.name}</span>
        <span className="clip-notes-count">{clip.notes.length}</span>
      </div>
      {clip.notes.length > 0 && (
        <svg
          className="clip-mini"
          viewBox={`0 0 ${Math.max(0.5, clip.length)} 26`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {clip.notes.map((note) => {
            const y = 2 + ((maxPitch + 2 - note.pitch) / (span + 4)) * 20;
            return (
              <rect
                key={note.id}
                x={note.start}
                y={Math.max(1, Math.min(23, y))}
                width={Math.max(0.05, note.duration)}
                height={1.9}
                rx={0.4}
                fill={withAlpha(track.color, 0.9)}
              />
            );
          })}
        </svg>
      )}
      <span className="clip-bar-label">{barLabel}</span>
      <span className="clip-resize" />
    </div>
  );
}

function Lane({ track, bpb, zoom }: { track: Track; bpb: number; zoom: number }) {
  const { project, ui } = useStore();
  const laneRef = useRef<HTMLDivElement>(null);
  const selectedTrack = ui.selectedTrackId === track.id;

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('.clip')) return;
    const rect = laneRef.current?.getBoundingClientRect();
    if (!rect) return;
    const beat = clamp((event.clientX - rect.left) / zoom, 0, project.bars * bpb - 0.25);
    const bar = Math.floor(beat / bpb) + 1;
    const bars = Math.max(1, Math.min(4, project.bars - bar + 1));
    const result = addEmptyClip(store.state.project, track.id, bar, bars);
    if (!result) return;
    store.setProject(result.project, {
      history: true,
      ui: { selectedTrackId: track.id, selectedClipId: result.clipId, showPianoRoll: true },
    });
    store.toast(`在${formatBarRange(bar, bars)}新建了空片段，双击音符格添加音符`, 'info');
  };

  return (
    <div
      ref={laneRef}
      className={`lane ${selectedTrack ? 'is-track-selected' : ''}`}
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest('.clip')) return;
        store.select(track.id, null, false);
      }}
      onDoubleClick={handleDoubleClick}
      style={{
        backgroundSize: `${bpb * zoom}px 100%, ${zoom}px 100%`,
      }}
    >
      {track.clips.map((clip) => (
        <ClipView
          key={clip.id}
          track={track}
          clip={clip}
          selected={ui.selectedClipId === clip.id}
          zoom={zoom}
          bpb={bpb}
          maxBeats={project.bars * bpb}
        />
      ))}
      {selectedTrack && track.clips.length === 0 && (
        <span className="lane-hint">双击此处新建片段</span>
      )}
    </div>
  );
}

export default function Arrangement() {
  const { project, ui } = useStore();
  const bpb = beatsPerBar(project.timeSignature);
  const beats = Math.max(projectBeats(project), totalBeats(project));
  const contentWidth = Math.max(560, beats * ui.zoom + 96);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<{ bar: number; value: string } | null>(null);
  const editorRef = useRef<HTMLInputElement>(null);
  const rulerDrag = useRef<{ startBeat: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (editor) {
      editorRef.current?.focus();
      editorRef.current?.select();
    }
  }, [editor]);

  const openEditorAt = (bar: number) => {
    const existing = project.chords.find((chord) => {
      const startBar = Math.floor(chord.start / bpb) + 1;
      return startBar === bar;
    });
    setEditor({ bar, value: existing?.symbol ?? '' });
  };

  const commitEditor = () => {
    if (!editor) return;
    const value = editor.value.trim();
    if (value && !parseChord(value)) {
      store.toast(`和弦「${value}」看不懂，试试 C、Am7、Fmaj7、Bbmaj7`, 'error');
      return;
    }
    store.setProject(setChordAtBar(store.state.project, editor.bar, value || null), { history: true });
    setEditor(null);
  };

  const beatFromRulerEvent = (clientX: number): number => {
    const rect = rulerRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return clamp((clientX - rect.left) / ui.zoom, 0, beats);
  };

  const onRulerPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const beat = snapBeat(beatFromRulerEvent(event.clientX), 0.25);
    rulerDrag.current = { startBeat: beat, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onRulerPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!rulerDrag.current) return;
    const beat = snapBeat(beatFromRulerEvent(event.clientX), 0.25);
    if (!rulerDrag.current.moved && Math.abs(beat - rulerDrag.current.startBeat) < 0.3) return;
    rulerDrag.current.moved = true;
    const start = Math.min(rulerDrag.current.startBeat, beat);
    const end = Math.max(rulerDrag.current.startBeat, beat);
    if (end - start >= 0.5) {
      store.setUi({ loopEnabled: true, loopStart: start, loopEnd: end });
    }
  };

  const onRulerPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = rulerDrag.current;
    rulerDrag.current = null;
    if (!drag) return;
    if (drag.moved) {
      const start = Math.min(drag.startBeat, snapBeat(beatFromRulerEvent(event.clientX), 0.25));
      const end = Math.max(drag.startBeat, snapBeat(beatFromRulerEvent(event.clientX), 0.25));
      if (end - start >= 0.5) {
        store.toast(
          `循环区间：${formatBarRange(Math.floor(start / bpb) + 1, Math.max(1, Math.round((end - start) / bpb)))}`,
          'info',
        );
      }
    } else {
      playbackEngine.seek(snapBeat(beatFromRulerEvent(event.clientX), 0.25));
    }
  };

  const addInstrumentTrack = (instrument: InstrumentId) => {
    const track = createTrack(instrument);
    store.setProject(addTrack(store.state.project, track), {
      history: true,
      ui: { selectedTrackId: track.id, selectedClipId: null, showPianoRoll: false },
    });
    store.toast(`已添加${INSTRUMENTS[instrument].label}音轨，双击音轨空白处可新建片段`, 'success');
  };

  return (
    <div className="arrange">
      <div className="arrange-scroll">
        <div className="arrange-inner">
          <div className="header-col">
            <div className="ruler-spacer">
              <span className="eyebrow">小节</span>
              <b>{project.bars}</b>
            </div>
            <div className="section-head">
              <span className="eyebrow">段落</span>
            </div>
            <div className="chord-head">
              <span className="eyebrow">和弦</span>
              <span className="chord-key">{project.keyRoot}{project.keyMode === 'minor' ? 'm' : ''}</span>
            </div>
            {project.tracks.map((track) => (
              <TrackHeader key={track.id} track={track} selected={ui.selectedTrackId === track.id} />
            ))}
            {project.audioTracks.map((track) => (
              <AudioTrackHeader
                key={track.id}
                track={track}
                selected={ui.selectedTrackId === track.id}
              />
            ))}
            <div className="add-track">
              <select
                value=""
                aria-label="添加音轨"
                onChange={(event) => {
                  if (event.target.value) addInstrumentTrack(event.target.value as InstrumentId);
                }}
              >
                <option value="">＋ 添加音轨</option>
                {INSTRUMENT_ORDER.map((instrument) => (
                  <option key={instrument} value={instrument}>
                    {INSTRUMENTS[instrument].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="timeline-viewport" ref={scrollRef}>
            <div className="timeline-content" style={{ width: contentWidth }}>
              <div
                className="ruler"
                ref={rulerRef}
                style={{
                  backgroundSize: `${ui.zoom}px 100%, ${bpb * ui.zoom}px 100%`,
                }}
                onPointerDown={onRulerPointerDown}
                onPointerMove={onRulerPointerMove}
                onPointerUp={onRulerPointerUp}
                onPointerCancel={() => {
                  rulerDrag.current = null;
                }}
              >
                {Array.from({ length: project.bars }, (_, index) => (
                  <span
                    key={index}
                    className="ruler-bar-label"
                    style={{ left: index * bpb * ui.zoom + 6 }}
                  >
                    {index + 1}
                  </span>
                ))}
                <span className="ruler-hint">拖动选择循环区间</span>
              </div>

              <div className="section-strip">
                {project.sections.map((section, index) => (
                  <button
                    key={section.id}
                    className={`section-band tone-${index % 3}`}
                    style={{
                      left: (section.startBar - 1) * bpb * ui.zoom,
                      width: section.bars * bpb * ui.zoom,
                    }}
                    title={`${section.name} · ${section.bars} 小节`}
                    onClick={() =>
                      store.setUi({
                        targetMode: 'range',
                        targetStart: section.startBar,
                        targetBars: section.bars,
                        aiOpen: true,
                      })
                    }
                  >
                    <span>{section.name}</span>
                    <em>{section.bars} 小节</em>
                  </button>
                ))}
                {project.sections.length === 0 && <span className="section-empty">还没有段落，让 AI 帮你规划结构</span>}
              </div>

              <div
                className="chord-lane"
                style={{ backgroundSize: `${bpb * ui.zoom}px 100%, ${ui.zoom}px 100%` }}
                onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                const beat = clamp((event.clientX - rect.left) / ui.zoom, 0, beats - 0.01);
                openEditorAt(Math.floor(beat / bpb) + 1);
              }}>
                {project.chords.map((chord) => (
                  <button
                    key={chord.id}
                    className="chord-chip"
                    style={{ left: chord.start * ui.zoom + 2, width: Math.max(38, chord.length * ui.zoom - 5) }}
                    title="点击编辑和弦"
                    onClick={(event) => {
                      event.stopPropagation();
                      openEditorAt(Math.floor(chord.start / bpb) + 1);
                    }}
                  >
                    {chord.symbol}
                  </button>
                ))}
                {editor && (
                  <input
                    ref={editorRef}
                    className="chord-input"
                    style={{
                      left: (editor.bar - 1) * bpb * ui.zoom + 3,
                      width: Math.max(64, bpb * ui.zoom - 7),
                    }}
                    value={editor.value}
                    placeholder="如 Am7"
                    spellCheck={false}
                    onChange={(event) => setEditor({ ...editor, value: event.target.value })}
                    onBlur={commitEditor}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitEditor();
                      if (event.key === 'Escape') setEditor(null);
                    }}
                  />
                )}
              </div>

              {project.tracks.map((track) => (
                <Lane key={track.id} track={track} bpb={bpb} zoom={ui.zoom} />
              ))}

              {project.audioTracks.map((track) => (
                <div
                  key={track.id}
                  className={`lane audio-lane ${ui.selectedTrackId === track.id ? 'is-track-selected' : ''}`}
                  onPointerDown={() => store.select(track.id, null, false)}
                  style={{ backgroundSize: `${bpb * ui.zoom}px 100%, ${ui.zoom}px 100%` }}
                >
                  {track.clips.map((clip) => (
                    <AudioClipView
                      key={clip.id}
                      track={track}
                      clip={clip}
                      selected={ui.selectedClipId === clip.id}
                      zoom={ui.zoom}
                      maxBeats={beats}
                    />
                  ))}
                </div>
              ))}

              <div className="timeline-add-spacer">
                {project.tracks.length === 0 && project.audioTracks.length === 0 ? (
                  <button className="empty-cta" onClick={() => store.setUi({ aiOpen: true })}>
                    <Plus size={14} /> 还没有音轨 —— 左侧添加，或让 AI 帮你编一首
                  </button>
                ) : (
                  <span className="timeline-tip">双击音轨空白处新建片段 · 双击片段打开钢琴卷帘</span>
                )}
              </div>

              {ui.loopEnabled && ui.loopEnd > ui.loopStart && (
                <div
                  className="loop-range"
                  style={{ left: ui.loopStart * ui.zoom, width: (ui.loopEnd - ui.loopStart) * ui.zoom }}
                  aria-hidden="true"
                >
                  <span>LOOP</span>
                </div>
              )}

              <Playhead zoom={ui.zoom} scrollRef={scrollRef} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
