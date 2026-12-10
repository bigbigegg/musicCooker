import type { AudioClip, Project } from '../types';

export interface AudioClipPlan {
  clip: AudioClip;
  /** 相对 session 起点的秒数。 */
  when: number;
  /** 源音频裁剪起点（秒）。 */
  offset: number;
  /** 播放的源音频时长（秒）。 */
  duration: number;
  playbackRate: number;
  /** 本次播放的输出时长（秒）。 */
  outputSeconds: number;
  /** 本段开始时的增益（0-1）；在淡入中途 seek/续播时大于 0。 */
  startGain: number;
  fadeIn: number;
  fadeOut: number;
  gain: number;
}

export function planAudioClip(
  clip: AudioClip,
  projectBpm: number,
  startBeat: number,
): AudioClipPlan | null {
  const playbackRate = projectBpm / clip.sourceBpm;
  if (!Number.isFinite(playbackRate) || playbackRate <= 0) return null;

  const outputSeconds = (clip.lengthBeats * 60) / projectBpm;
  const sourceSeconds = Math.min(
    (clip.lengthBeats * 60) / clip.sourceBpm,
    clip.sourceDuration - clip.offsetSeconds,
  );
  if (outputSeconds <= 0 || sourceSeconds <= 0) return null;

  const audibleOutput = Math.min(outputSeconds, sourceSeconds / playbackRate);
  const elapsedBeats = Math.max(0, startBeat - clip.startBeat);
  const elapsedOutput = Math.min(audibleOutput, (elapsedBeats * 60) / projectBpm);
  const elapsedSource = elapsedOutput * playbackRate;
  const remainingSource = sourceSeconds - elapsedSource;
  if (remainingSource <= 0.01) return null;

  const when = Math.max(0, ((clip.startBeat - startBeat) * 60) / projectBpm);
  const outputRemaining = audibleOutput - elapsedOutput;
  const startGain = clip.fadeIn > 0 ? Math.min(1, elapsedOutput / clip.fadeIn) : 1;
  const fadeIn = Math.max(0, Math.min(clip.fadeIn - elapsedOutput, outputRemaining));
  const fadeOut = Math.max(0, Math.min(clip.fadeOut, outputRemaining - fadeIn));

  return {
    clip,
    when,
    offset: clip.offsetSeconds + elapsedSource,
    duration: remainingSource,
    playbackRate,
    outputSeconds: outputRemaining,
    startGain,
    fadeIn,
    fadeOut,
    gain: 10 ** (clip.gainDb / 20),
  };
}

/** 将计划截断到 `maxOutputSeconds` 输出窗口内，用于循环边界避免跨轮重叠。 */
export function limitAudioPlan(plan: AudioClipPlan, maxOutputSeconds: number): AudioClipPlan | null {
  if (!Number.isFinite(maxOutputSeconds)) return plan;
  if (plan.when >= maxOutputSeconds) return null;
  const remaining = maxOutputSeconds - plan.when;
  const outputSeconds = Math.min(plan.outputSeconds, remaining);
  if (outputSeconds <= 0.01) return null;
  const duration = Math.min(plan.duration, outputSeconds * plan.playbackRate);
  if (duration <= 0.01) return null;
  const fadeIn = Math.max(0, Math.min(plan.fadeIn, outputSeconds));
  const fadeOut = Math.max(0, Math.min(plan.fadeOut, outputSeconds - fadeIn));
  return { ...plan, outputSeconds, duration, fadeIn, fadeOut };
}

export function adjustAudioPlan(plan: AudioClipPlan, lateSeconds: number): AudioClipPlan | null {
  if (lateSeconds <= 0) return plan;
  if (lateSeconds >= plan.outputSeconds) return null;
  const lateSource = lateSeconds * plan.playbackRate;
  const duration = plan.duration - lateSource;
  if (duration <= 0.01) return null;
  const outputSeconds = plan.outputSeconds - lateSeconds;
  const startGain =
    plan.fadeIn > 0
      ? plan.startGain + (1 - plan.startGain) * Math.min(1, lateSeconds / plan.fadeIn)
      : 1;
  return {
    ...plan,
    when: 0,
    offset: plan.offset + lateSource,
    duration,
    outputSeconds,
    startGain,
    fadeIn: Math.max(0, plan.fadeIn - lateSeconds),
    fadeOut: Math.min(plan.fadeOut, outputSeconds),
  };
}

export function connectAudioPlan(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  plan: AudioClipPlan,
  startAt: number,
): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = plan.playbackRate;

  const gain = ctx.createGain();
  const output = plan.outputSeconds;
  const fadeIn = Math.min(plan.fadeIn, output);
  const fadeOut = Math.min(plan.fadeOut, output - fadeIn);

  gain.gain.setValueAtTime(fadeIn > 0 ? plan.gain * plan.startGain : plan.gain, startAt);
  if (fadeIn > 0) gain.gain.linearRampToValueAtTime(plan.gain, startAt + fadeIn);
  if (fadeOut > 0) {
    gain.gain.setValueAtTime(plan.gain, startAt + output - fadeOut);
    gain.gain.linearRampToValueAtTime(0, startAt + output);
  }

  source.connect(gain).connect(destination);
  source.start(startAt, plan.offset, plan.duration);
  source.stop(startAt + output);
  return source;
}

export function audioSignature(project: Project): string {
  return (project.audioTracks ?? [])
    .map((track) => {
      const clips = track.clips
        .map((clip) =>
          [
            clip.assetId,
            clip.startBeat,
            clip.lengthBeats,
            clip.offsetSeconds,
            clip.sourceBpm,
            clip.gainDb,
            clip.fadeIn,
            clip.fadeOut,
          ].join(':'),
        )
        .join(',');
      return `${track.id}=${clips}`;
    })
    .join('|');
}
