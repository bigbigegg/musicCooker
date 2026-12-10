import type { AudioTrack } from '../types';
import { store, useStore } from '../state/store';
import { removeAudioTrack, updateAudioTrack } from '../lib/audio-project';
import { withAlpha } from '../lib/color';
import { Trash, Volume } from './Icons';

export default function AudioTrackHeader({
  track,
  selected,
}: {
  track: AudioTrack;
  selected: boolean;
}) {
  useStore();

  const patch = (changes: Partial<AudioTrack>, history = true) => {
    store.setProject(updateAudioTrack(store.state.project, track.id, changes), { history });
  };

  return (
    <div
      className={`track-head audio-track-head ${selected ? 'is-selected' : ''}`}
      onClick={() => store.select(track.id, null, false)}
    >
      <div className="track-accent" style={{ background: track.color }} />
      <div className="track-head-body">
        <div className="track-row">
          <span
            className="track-badge"
            style={{ background: withAlpha(track.color, 0.16), color: track.color }}
          >
            WAV
          </span>
          <input
            className="track-name-input"
            value={track.name}
            spellCheck={false}
            aria-label="音频轨名称"
            onChange={(event) => patch({ name: event.target.value.slice(0, 24) }, false)}
            onBlur={() => {
              if (!track.name.trim()) patch({ name: '音频轨' }, true);
            }}
          />
          <button
            className={`chip-btn ${track.muted ? 'is-on' : ''}`}
            title={track.muted ? '取消静音' : '静音'}
            onClick={(event) => {
              event.stopPropagation();
              patch({ muted: !track.muted });
            }}
          >
            M
          </button>
          <button
            className={`chip-btn solo ${track.solo ? 'is-on' : ''}`}
            title={track.solo ? '取消独奏' : '独奏'}
            onClick={(event) => {
              event.stopPropagation();
              patch({ solo: !track.solo });
            }}
          >
            S
          </button>
        </div>
        <div className="track-row track-row-2">
          <span className="audio-kind">音频</span>
          <span className="vol-wrap" onClick={(event) => event.stopPropagation()}>
            <Volume size={13} />
            <input
              type="range"
              className="vol-slider"
              min={0}
              max={1.3}
              step={0.01}
              value={track.volume}
              aria-label={`${track.name} 音量`}
              onPointerDown={() => store.beginHistory()}
              onChange={(event) => patch({ volume: Number(event.target.value) }, false)}
              onPointerUp={() => store.endHistory()}
            />
          </span>
          <span className="pan-wrap" onClick={(event) => event.stopPropagation()}>
            <span className="pan-label">PAN</span>
            <input
              type="range"
              className="vol-slider"
              min={-1}
              max={1}
              step={0.01}
              value={track.pan}
              aria-label={`${track.name} 声像`}
              onPointerDown={() => store.beginHistory()}
              onChange={(event) => patch({ pan: Number(event.target.value) }, false)}
              onPointerUp={() => store.endHistory()}
            />
          </span>
          <button
            className="track-del"
            title="删除音频轨"
            onClick={(event) => {
              event.stopPropagation();
              store.setProject(removeAudioTrack(store.state.project, track.id), {
                history: true,
                ui: {
                  selectedTrackId: null,
                  selectedClipId: null,
                  audioInspectorClipId: null,
                  showPianoRoll: false,
                },
              });
              store.toast(`已删除「${track.name}」，可以撤销`, 'info');
            }}
          >
            <Trash size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
