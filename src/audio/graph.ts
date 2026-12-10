/**
 * 音频图：主链路（总线压缩 + 限幅）、每轨音量/声像/混响发送。
 * 实时播放与离线导出共用同一套结构。
 */

export interface TrackLike {
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
}

export interface MasterChain {
  master: GainNode;
  compressor: DynamicsCompressorNode;
}

export interface SessionChain {
  mix: GainNode;
  reverb: ConvolverNode;
  reverbReturn: GainNode;
}

export interface TrackBus {
  input: GainNode;
  volume: GainNode;
  pan: StereoPannerNode;
  send: GainNode;
}

export function createImpulse(ctx: BaseAudioContext, seconds = 3.2, decay = 2.8): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * seconds));
  const buffer = ctx.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const progress = i / length;
      const envelope = Math.pow(1 - progress, decay);
      const white = Math.random() * 2 - 1;
      last = last * 0.6 + white * 0.4;
      data[i] = last * envelope * (channel === 0 ? 1 : 0.94);
    }
  }
  return buffer;
}

export function createMasterChain(ctx: BaseAudioContext, destination: AudioNode): MasterChain {
  const master = ctx.createGain();
  master.gain.value = 0.82;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 22;
  compressor.ratio.value = 3.2;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.24;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  master.connect(compressor).connect(limiter).connect(destination);
  return { master, compressor };
}

export function createSession(ctx: BaseAudioContext, master: GainNode): SessionChain {
  const mix = ctx.createGain();
  mix.gain.value = 0.92;
  mix.connect(master);

  const reverb = ctx.createConvolver();
  reverb.buffer = createImpulse(ctx);
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 6800;
  const reverbReturn = ctx.createGain();
  reverbReturn.gain.value = 0.85;
  reverb.connect(tone).connect(reverbReturn).connect(mix);
  return { mix, reverb, reverbReturn };
}

export function createTrackBus(
  ctx: BaseAudioContext,
  session: SessionChain,
  options: { volume: number; pan: number; reverb: number },
): TrackBus {
  const input = ctx.createGain();
  const volume = ctx.createGain();
  volume.gain.value = options.volume;
  const pan = ctx.createStereoPanner();
  pan.pan.value = Math.max(-1, Math.min(1, options.pan));
  const send = ctx.createGain();
  send.gain.value = Math.max(0, Math.min(1, options.reverb));
  input.connect(volume).connect(pan).connect(session.mix);
  input.connect(send).connect(session.reverb);
  return { input, volume, pan, send };
}

export function trackAudible(track: TrackLike, anySolo: boolean): boolean {
  return !track.muted && (!anySolo || track.solo);
}

export function updateTrackBus(bus: TrackBus, track: TrackLike, anySolo: boolean): void {
  const audible = trackAudible(track, anySolo);
  const target = audible ? Math.max(0, Math.min(1.3, track.volume)) : 0;
  bus.volume.gain.setTargetAtTime(target, 0, 0.01);
  bus.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, track.pan)), 0, 0.01);
}
