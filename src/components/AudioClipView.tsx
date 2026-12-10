import { useRef, useState } from 'react';
import type { AudioClip, AudioTrack } from '../types';
import { store, useStore } from '../state/store';
import { updateAudioClip } from '../lib/audio-project';
import { clamp, snapBeat } from '../lib/format';
import { withAlpha } from '../lib/color';
import { useAudioPeaks } from './useAudioPeaks';
import { sliceWaveform, WAVEFORM_BUCKETS } from '../audio/waveform';

interface Props {
  track: AudioTrack;
  clip: AudioClip;
  selected: boolean;
  zoom: number;
  maxBeats: number;
}

export default function AudioClipView({ track, clip, selected, zoom, maxBeats }: Props) {
  useStore();
  const { peaks, error } = useAudioPeaks(clip.assetId);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    origStart: number;
    origLength: number;
    maxStart: number;
    mode: 'move' | 'resize';
    moved: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    store.select(track.id, clip.id, false);
    const rect = event.currentTarget.getBoundingClientRect();
    const mode = event.clientX > rect.right - 14 ? 'resize' : 'move';
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      origStart: clip.startBeat,
      origLength: clip.lengthBeats,
      maxStart: Math.max(0, maxBeats),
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
    const snap = event.altKey ? 0 : 0.25;
    if (drag.mode === 'move') {
      const startBeat = clamp(snapBeat(drag.origStart + delta, snap), 0, drag.maxStart);
      store.setProject(updateAudioClip(store.state.project, clip.id, { startBeat }), {
        history: false,
      });
    } else {
      const maxBySource = ((clip.sourceDuration - clip.offsetSeconds) * clip.sourceBpm) / 60;
      const lengthBeats = clamp(
        snapBeat(drag.origLength + delta, snap),
        0.25,
        Math.max(0.25, Math.min(maxBeats - drag.origStart, maxBySource)),
      );
      store.setProject(updateAudioClip(store.state.project, clip.id, { lengthBeats }), {
        history: false,
      });
    }
  };

  const onPointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (drag?.moved) store.endHistory();
  };

  const width = Math.max(18, clip.lengthBeats * zoom);
  const lengthSeconds = (clip.lengthBeats * 60) / (clip.sourceBpm > 0 ? clip.sourceBpm : 120);
  const bars = peaks
    ? sliceWaveform(peaks, clip.offsetSeconds, lengthSeconds, clip.sourceDuration)
    : new Float32Array(WAVEFORM_BUCKETS);

  return (
    <div
      className={`clip audio-clip ${selected ? 'is-selected' : ''} ${dragging ? 'is-dragging' : ''} ${error ? 'is-missing' : ''}`}
      style={{
        left: clip.startBeat * zoom,
        width,
        background: `linear-gradient(180deg, ${withAlpha(track.color, 0.24)}, ${withAlpha(track.color, 0.09)})`,
        borderColor: withAlpha(track.color, selected ? 0.9 : 0.45),
      }}
      title={`${clip.name} · 双击调整增益/淡入淡出`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={onPointerUp}
      onDoubleClick={(event) => {
        event.stopPropagation();
        store.openAudioClip(track.id, clip.id);
      }}
    >
      <div className="clip-top" style={{ color: track.color }}>
        <span className="clip-name">{clip.name}</span>
        <span className="clip-notes-count">{error ? '音频丢失' : 'WAV'}</span>
      </div>
      <svg
        className="audio-waveform"
        viewBox={`0 0 ${bars.length} 24`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {Array.from(bars).map((value, index) => (
          <rect
            key={index}
            x={index}
            y={12 - value * 11}
            width={0.8}
            height={Math.max(0.5, value * 22)}
            fill={withAlpha(track.color, 0.85)}
          />
        ))}
      </svg>
      <span className="clip-resize" />
    </div>
  );
}
