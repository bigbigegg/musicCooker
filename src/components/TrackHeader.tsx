import { INSTRUMENTS, type Track } from '../types';
import { store, useStore } from '../state/store';
import { removeTrack, updateTrack } from '../lib/edits';
import { withAlpha } from '../lib/color';
import { Trash, Volume } from './Icons';

interface Props {
  track: Track;
  selected: boolean;
}

export default function TrackHeader({ track, selected }: Props) {
  useStore();
  const meta = INSTRUMENTS[track.instrument];

  const patch = (changes: Parameters<typeof updateTrack>[2], history = true) => {
    store.setProject(updateTrack(store.state.project, track.id, changes), { history });
  };

  const changeInstrument = (instrument: Track['instrument']) => {
    const nextMeta = INSTRUMENTS[instrument];
    const wasDefaultName = track.name === meta.label;
    store.setProject(
      updateTrack(store.state.project, track.id, {
        instrument,
        color: nextMeta.color,
        name: wasDefaultName ? nextMeta.label : track.name,
      }),
      { history: true },
    );
  };

  const deleteTrack = () => {
    store.setProject(removeTrack(store.state.project, track.id), {
      history: true,
      ui: { selectedTrackId: null, selectedClipId: null, showPianoRoll: false },
    });
    store.toast(`已删除「${track.name}」，可以撤销`, 'info');
  };

  return (
    <div
      className={`track-head ${selected ? 'is-selected' : ''}`}
      onClick={() => store.select(track.id, null, false)}
    >
      <div className="track-accent" style={{ background: track.color }} />
      <div className="track-head-body">
        <div className="track-row">
          <span className="track-badge" style={{ background: withAlpha(track.color, 0.16), color: track.color }}>
            {meta.short}
          </span>
          <input
            className="track-name-input"
            value={track.name}
            spellCheck={false}
            aria-label="音轨名称"
            onChange={(event) => patch({ name: event.target.value.slice(0, 24) }, false)}
            onBlur={() => {
              if (!track.name.trim()) patch({ name: meta.label }, true);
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
          <select
            className="inst-select"
            value={track.instrument}
            title="更换乐器"
            onChange={(event) => changeInstrument(event.target.value as Track['instrument'])}
            onClick={(event) => event.stopPropagation()}
          >
            {Object.values(INSTRUMENTS).map((instrument) => (
              <option key={instrument.id} value={instrument.id}>
                {instrument.label}
              </option>
            ))}
          </select>
          <span className="vol-wrap" onClick={(event) => event.stopPropagation()}>
            <Volume size={13} />
            <input
              type="range"
              className="vol-slider"
              min={0}
              max={1}
              step={0.01}
              value={track.volume}
              aria-label={`${track.name} 音量`}
              onPointerDown={() => store.beginHistory()}
              onChange={(event) => patch({ volume: Number(event.target.value) }, false)}
              onPointerUp={() => store.endHistory()}
            />
          </span>
          <button
            className="track-del"
            title="删除音轨"
            onClick={(event) => {
              event.stopPropagation();
              deleteTrack();
            }}
          >
            <Trash size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
