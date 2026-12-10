import { useState } from 'react';
import { store, useStore } from '../state/store';
import { locateAnyClip } from '../lib/edits';
import {
  audioClipLimits,
  removeAudioClip,
  updateAudioClip,
} from '../lib/audio-project';
import { X } from './Icons';

function NumberInput({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const clampValue = (next: number) => Math.min(max, Math.max(min, next));
  return (
    <label>
      {label}
      <input
        type="number"
        value={draft ?? String(value)}
        min={min}
        max={max}
        step={step}
        onFocus={() => {
          store.beginHistory();
          setDraft(String(value));
        }}
        onBlur={() => {
          setDraft(null);
          store.endHistory();
        }}
        onChange={(event) => {
          const raw = event.target.value;
          setDraft(raw);
          if (raw.trim() === '' || raw === '-' || raw === '.' || raw === '-.') return;
          const next = Number(raw);
          if (Number.isFinite(next)) onChange(clampValue(next));
        }}
      />
    </label>
  );
}

export default function AudioInspector() {
  const { project, ui } = useStore();
  const located = locateAnyClip(project, ui.audioInspectorClipId);
  if (!located || located.kind !== 'audio') return null;
  const { track, clip } = located;
  const limits = audioClipLimits(clip, project.bpm);

  const patch = (changes: Parameters<typeof updateAudioClip>[2]) => {
    store.setProject(updateAudioClip(project, clip.id, changes), { history: false });
  };

  return (
    <aside className="audio-inspector" role="dialog" aria-label="音频片段设置">
      <div className="audio-inspector-head">
        <div>
          <span className="eyebrow">音频片段</span>
          <b>{clip.name}</b>
          <small>{track.name}</small>
        </div>
        <button className="icon-btn small" title="关闭" onClick={() => store.closeAudioInspector()}>
          <X size={14} />
        </button>
      </div>

      <NumberInput
        label="增益（dB）"
        value={clip.gainDb}
        min={-60}
        max={12}
        step={0.5}
        onChange={(gainDb) => patch({ gainDb })}
      />
      <NumberInput
        label="淡入（秒）"
        value={clip.fadeIn}
        min={0}
        max={limits.maxFade}
        step={0.05}
        onChange={(fadeIn) => patch({ fadeIn })}
      />
      <NumberInput
        label="淡出（秒）"
        value={clip.fadeOut}
        min={0}
        max={limits.maxFade}
        step={0.05}
        onChange={(fadeOut) => patch({ fadeOut })}
      />
      <NumberInput
        label="源偏移（秒）"
        value={clip.offsetSeconds}
        min={0}
        max={limits.maxOffset}
        step={0.05}
        onChange={(offsetSeconds) => patch({ offsetSeconds })}
      />

      <div className="audio-inspector-actions">
        <button
          className="chip-btn"
          onClick={() => {
            store.setProject(removeAudioClip(project, clip.id), {
              history: true,
              ui: {
                selectedClipId: null,
                audioInspectorClipId: null,
                showPianoRoll: false,
              },
            });
            store.toast('音频片段已删除，可以撤销', 'info');
          }}
        >
          删除片段
        </button>
        <button className="chip-btn" onClick={() => store.closeAudioInspector()}>
          完成
        </button>
      </div>
    </aside>
  );
}
