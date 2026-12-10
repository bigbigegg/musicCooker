/**
 * 纯 Web Audio 合成器：不依赖采样包，所有音色都是实时合成的。
 * 同一个函数同时用于实时播放和离线渲染（WAV 导出），保证听到的就是导出的。
 */

import type { InstrumentId } from '../types';

export interface VoiceKit {
  ctx: BaseAudioContext;
  noise: AudioBuffer;
  guitar: AudioBuffer;
  guitarBaseFreq: number;
}

const GUITAR_BASE_MIDI = 60;
const GUITAR_BASE_FREQ = 440 * Math.pow(2, (GUITAR_BASE_MIDI - 69) / 12);

function createNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const seconds = 2;
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    last = last * 0.35 + white * 0.65;
    data[i] = last;
  }
  return buffer;
}

/** Karplus–Strong 拨弦，用一段噪声作为激励，生成自然衰减的吉他音色。 */
function createGuitarBuffer(ctx: BaseAudioContext): AudioBuffer {
  const seconds = 2.6;
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const period = Math.max(2, Math.round(ctx.sampleRate / GUITAR_BASE_FREQ));
  let previous = 0;
  for (let i = 0; i < period; i += 1) {
    const white = Math.random() * 2 - 1;
    previous = previous * 0.5 + white * 0.5;
    data[i] = previous;
  }
  const damping = 0.996;
  for (let i = period; i < length; i += 1) {
    const a = data[i - period];
    const b = data[i - period + 1] ?? data[i - period];
    data[i] = ((a + b) / 2) * damping;
  }
  return buffer;
}

export function createVoiceKit(ctx: BaseAudioContext): VoiceKit {
  return {
    ctx,
    noise: createNoiseBuffer(ctx),
    guitar: createGuitarBuffer(ctx),
    guitarBaseFreq: GUITAR_BASE_FREQ,
  };
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function noiseSource(kit: VoiceKit, when: number, duration: number): AudioBufferSourceNode {
  const source = kit.ctx.createBufferSource();
  source.buffer = kit.noise;
  source.loop = true;
  source.start(when);
  source.stop(when + duration + 0.05);
  return source;
}

function safeStop(nodes: Array<{ stop: (when?: number) => void }>, when: number): void {
  for (const node of nodes) {
    try {
      node.stop(when);
    } catch {
      /* already stopped */
    }
  }
}

function pianoWave(ctx: BaseAudioContext): PeriodicWave {
  const harmonics = [0, 1, 0.42, 0.24, 0.14, 0.09, 0.055, 0.035, 0.022, 0.014, 0.009, 0.006];
  const real = new Float32Array(harmonics.length);
  const imag = new Float32Array(harmonics.length);
  for (let i = 0; i < harmonics.length; i += 1) imag[i] = harmonics[i];
  return ctx.createPeriodicWave(real, imag);
}

function playPiano(kit: VoiceKit, dest: AudioNode, midi: number, when: number, duration: number, velocity: number): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const release = Math.min(3.4, duration + 0.9);
  const end = when + release;
  const amp = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(12000, 900 + velocity * 5200 + freq * 1.4), when);
  filter.frequency.exponentialRampToValueAtTime(Math.max(400, 380 + freq * 0.9), when + Math.max(0.2, release * 0.75));
  filter.Q.value = 0.5;
  const peak = 0.16 + velocity * 0.2;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(peak, when + 0.006);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.12), when + Math.min(1.4, release * 0.55));
  amp.gain.exponentialRampToValueAtTime(0.0001, end);

  const osc = ctx.createOscillator();
  osc.setPeriodicWave(pianoWave(ctx));
  osc.frequency.setValueAtTime(freq, when);
  osc.detune.value = (Math.random() - 0.5) * 4;
  osc.connect(filter).connect(amp).connect(dest);
  osc.start(when);
  osc.stop(end + 0.05);

  // 低音区加一点第二泛音，让声音更厚
  if (midi < 52) {
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = freq;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.18;
    sub.connect(subGain).connect(amp);
    sub.start(when);
    sub.stop(end + 0.05);
  }
}

function playEPiano(kit: VoiceKit, dest: AudioNode, midi: number, when: number, duration: number, velocity: number): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const end = when + Math.min(duration + 0.7, 4);
  const amp = ctx.createGain();
  const peak = 0.12 + velocity * 0.18;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(peak, when + 0.004);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.25), when + Math.min(2.2, duration + 0.3));
  amp.gain.exponentialRampToValueAtTime(0.0001, end + 0.25);
  amp.connect(dest);

  const carrier = ctx.createOscillator();
  carrier.frequency.value = freq;
  const mod = ctx.createOscillator();
  mod.frequency.value = freq * 2;
  const modGain = ctx.createGain();
  modGain.gain.setValueAtTime(freq * 2.2 * (0.4 + velocity * 0.8), when);
  modGain.gain.exponentialRampToValueAtTime(freq * 0.08, when + 0.7);
  mod.connect(modGain).connect(carrier.frequency);
  carrier.connect(amp);
  carrier.start(when);
  mod.start(when);
  carrier.stop(end + 0.3);
  mod.stop(end + 0.3);

  // 轻微颤音，像电钢的琴桥
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 4.8;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.025;
  lfo.connect(lfoGain).connect(amp.gain);
  lfo.start(when + 0.15);
  lfo.stop(end + 0.3);
}

function playGuitar(kit: VoiceKit, dest: AudioNode, midi: number, when: number, duration: number, velocity: number): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const end = when + Math.min(duration + 1.4, 3);
  const source = ctx.createBufferSource();
  source.buffer = kit.guitar;
  source.playbackRate.value = freq / kit.guitarBaseFreq;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2600 + velocity * 2600;
  filter.Q.value = 0.6;
  const body = ctx.createBiquadFilter();
  body.type = 'peaking';
  body.frequency.value = 210;
  body.gain.value = 3.5;
  body.Q.value = 1.1;
  const amp = ctx.createGain();
  const peak = 0.16 + velocity * 0.22;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(peak, when + 0.004);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.4), when + Math.min(0.5, duration * 0.5));
  amp.gain.exponentialRampToValueAtTime(0.0001, end);
  source.connect(body).connect(filter).connect(amp).connect(dest);
  source.start(when, 0);
  source.stop(end + 0.05);
}

function playBass(kit: VoiceKit, dest: AudioNode, midi: number, when: number, duration: number, velocity: number): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const hold = Math.min(duration, 6);
  const end = when + hold;
  const amp = ctx.createGain();
  const peak = 0.2 + velocity * 0.2;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(peak, when + 0.012);
  amp.gain.setValueAtTime(peak * 0.92, Math.max(when + 0.02, end - 0.05));
  amp.gain.exponentialRampToValueAtTime(0.0001, end + 0.12);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(320 + velocity * 520, when);
  filter.frequency.exponentialRampToValueAtTime(150, end + 0.05);
  filter.Q.value = 4;

  const saw = ctx.createOscillator();
  saw.type = 'sawtooth';
  saw.frequency.value = freq;
  const sub = ctx.createOscillator();
  sub.type = 'square';
  sub.frequency.value = freq / 2;
  const subGain = ctx.createGain();
  subGain.gain.value = 0.35;
  saw.connect(filter);
  sub.connect(subGain).connect(filter);
  filter.connect(amp).connect(dest);
  saw.start(when);
  sub.start(when);
  safeStop([saw, sub], end + 0.2);
}

function playStringsLike(
  kit: VoiceKit,
  dest: AudioNode,
  midi: number,
  when: number,
  duration: number,
  velocity: number,
  options: { attack: number; release: number; cutoff: number; peak: number; detune: number; sub?: boolean },
): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const hold = Math.min(duration, 10);
  const end = when + hold;
  const amp = ctx.createGain();
  const peak = options.peak * (0.6 + velocity * 0.7);
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.linearRampToValueAtTime(peak, when + options.attack);
  amp.gain.setValueAtTime(peak, Math.max(when + options.attack, end - 0.03));
  amp.gain.exponentialRampToValueAtTime(0.0001, end + options.release);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(options.cutoff * (0.7 + velocity * 0.5), when);
  filter.frequency.linearRampToValueAtTime(options.cutoff * 0.65, end + options.release);
  filter.Q.value = 0.4;

  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 4.4;
  const vibratoGain = ctx.createGain();
  vibratoGain.gain.value = 4;
  vibrato.connect(vibratoGain);

  const oscillators: OscillatorNode[] = [];
  const detunes = [-options.detune, 0, options.detune];
  for (const cents of detunes) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    osc.detune.value = cents + (Math.random() - 0.5) * 3;
    vibratoGain.connect(osc.detune);
    const oscGain = ctx.createGain();
    oscGain.gain.value = 1 / detunes.length;
    osc.connect(oscGain).connect(filter);
    osc.start(when);
    oscillators.push(osc);
  }
  if (options.sub) {
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.value = freq / 2;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.12;
    sub.connect(subGain).connect(filter);
    sub.start(when);
    oscillators.push(sub);
  }
  filter.connect(amp).connect(dest);
  vibrato.start(when);
  vibrato.stop(end + options.release + 0.1);
  safeStop(oscillators, end + options.release + 0.1);
}

function playLead(kit: VoiceKit, dest: AudioNode, midi: number, when: number, duration: number, velocity: number): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const hold = Math.min(duration, 8);
  const end = when + hold;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 3;
  filter.frequency.setValueAtTime(5200, when);
  filter.frequency.exponentialRampToValueAtTime(1300, when + Math.min(0.45, hold * 0.4));
  const amp = ctx.createGain();
  const peak = 0.07 + velocity * 0.12;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.linearRampToValueAtTime(peak, when + 0.015);
  amp.gain.setValueAtTime(peak * 0.82, Math.max(when + 0.02, end - 0.02));
  amp.gain.exponentialRampToValueAtTime(0.0001, end + 0.12);

  const saw = ctx.createOscillator();
  saw.type = 'sawtooth';
  saw.frequency.value = freq;
  const square = ctx.createOscillator();
  square.type = 'square';
  square.frequency.value = freq * 2.003;
  const squareGain = ctx.createGain();
  squareGain.gain.value = 0.18;
  saw.connect(filter);
  square.connect(squareGain).connect(filter);
  filter.connect(amp).connect(dest);
  saw.start(when);
  square.start(when);
  safeStop([saw, square], end + 0.2);
}

function playPluck(kit: VoiceKit, dest: AudioNode, midi: number, when: number, duration: number, velocity: number): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const end = when + Math.min(duration + 0.35, 1.6);
  const amp = ctx.createGain();
  const peak = 0.12 + velocity * 0.16;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(peak, when + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, end);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(6000, when);
  filter.frequency.exponentialRampToValueAtTime(900, when + 0.28);
  filter.Q.value = 2;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  const osc2 = ctx.createOscillator();
  osc2.type = 'square';
  osc2.frequency.value = freq * 2.002;
  const osc2Gain = ctx.createGain();
  osc2Gain.gain.value = 0.22;
  osc.connect(filter);
  osc2.connect(osc2Gain).connect(filter);
  filter.connect(amp).connect(dest);
  osc.start(when);
  osc2.start(when);
  safeStop([osc, osc2], end + 0.05);
}

function playOrgan(kit: VoiceKit, dest: AudioNode, midi: number, when: number, duration: number, velocity: number): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const hold = Math.min(duration, 8);
  const end = when + hold;
  const amp = ctx.createGain();
  const peak = 0.05 + velocity * 0.08;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.linearRampToValueAtTime(peak, when + 0.02);
  amp.gain.setValueAtTime(peak, Math.max(when + 0.02, end - 0.03));
  amp.gain.exponentialRampToValueAtTime(0.0001, end + 0.09);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 3600;
  const partials = [1, 2, 3, 4, 6];
  const gains = [1, 0.55, 0.35, 0.22, 0.1];
  const oscillators: OscillatorNode[] = [];
  partials.forEach((ratio, index) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq * ratio;
    const gain = ctx.createGain();
    gain.gain.value = gains[index];
    osc.connect(gain).connect(filter);
    osc.start(when);
    oscillators.push(osc);
  });
  filter.connect(amp).connect(dest);
  safeStop(oscillators, end + 0.15);
}

function playBells(kit: VoiceKit, dest: AudioNode, midi: number, when: number, duration: number, velocity: number): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const end = when + Math.min(duration + 1.8, 4);
  const amp = ctx.createGain();
  const peak = 0.07 + velocity * 0.1;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(peak, when + 0.004);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.15), when + 0.8);
  amp.gain.exponentialRampToValueAtTime(0.0001, end);

  const carrier = ctx.createOscillator();
  carrier.frequency.value = freq;
  const mod = ctx.createOscillator();
  mod.frequency.value = freq * 3.51;
  const modGain = ctx.createGain();
  modGain.gain.setValueAtTime(freq * 1.4 * (0.5 + velocity), when);
  modGain.gain.exponentialRampToValueAtTime(freq * 0.05, when + 0.9);
  mod.connect(modGain).connect(carrier.frequency);
  carrier.connect(amp).connect(dest);
  carrier.start(when);
  mod.start(when);
  safeStop([carrier, mod], end + 0.1);

  const shimmer = ctx.createOscillator();
  shimmer.type = 'sine';
  shimmer.frequency.value = freq * 2.76;
  const shimmerGain = ctx.createGain();
  shimmerGain.gain.setValueAtTime(0.0001, when);
  shimmerGain.gain.exponentialRampToValueAtTime(peak * 0.22, when + 0.01);
  shimmerGain.gain.exponentialRampToValueAtTime(0.0001, when + 1.4);
  shimmer.connect(shimmerGain).connect(dest);
  shimmer.start(when);
  shimmer.stop(when + 1.5);
}

function drumKick(kit: VoiceKit, dest: AudioNode, when: number, velocity: number): void {
  const { ctx } = kit;
  const amp = ctx.createGain();
  const peak = 0.55 * velocity;
  amp.gain.setValueAtTime(peak, when);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.42);
  amp.connect(dest);
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(160, when);
  osc.frequency.exponentialRampToValueAtTime(46, when + 0.11);
  osc.connect(amp);
  osc.start(when);
  osc.stop(when + 0.45);
  const click = noiseSource(kit, when, 0.02);
  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(0.16 * velocity, when);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.02);
  const clickFilter = ctx.createBiquadFilter();
  clickFilter.type = 'bandpass';
  clickFilter.frequency.value = 1800;
  click.connect(clickFilter).connect(clickGain).connect(dest);
}

function drumSnare(kit: VoiceKit, dest: AudioNode, when: number, velocity: number, ghost = false): void {
  const { ctx } = kit;
  const amp = ctx.createGain();
  const peak = (ghost ? 0.12 : 0.32) * velocity;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.linearRampToValueAtTime(peak, when + 0.003);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + (ghost ? 0.09 : 0.19));
  const noise = noiseSource(kit, when, 0.25);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1900;
  band.Q.value = 0.9;
  noise.connect(band).connect(amp).connect(dest);
  const tone = ctx.createOscillator();
  tone.type = 'triangle';
  tone.frequency.setValueAtTime(190, when);
  tone.frequency.exponentialRampToValueAtTime(150, when + 0.08);
  const toneGain = ctx.createGain();
  toneGain.gain.setValueAtTime(peak * 0.6, when);
  toneGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.1);
  tone.connect(toneGain).connect(dest);
  tone.start(when);
  tone.stop(when + 0.12);
}

function drumHat(kit: VoiceKit, dest: AudioNode, when: number, velocity: number, open = false): void {
  const { ctx } = kit;
  const amp = ctx.createGain();
  const peak = (open ? 0.14 : 0.1) * velocity;
  const decay = open ? 0.32 : 0.055;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.linearRampToValueAtTime(peak, when + 0.002);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + decay);
  const noise = noiseSource(kit, when, decay + 0.05);
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 7200;
  noise.connect(high).connect(amp).connect(dest);
}

function drumCymbal(kit: VoiceKit, dest: AudioNode, when: number, velocity: number, crash = false): void {
  const { ctx } = kit;
  const decay = crash ? 1.5 : 0.7;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.linearRampToValueAtTime((crash ? 0.12 : 0.07) * velocity, when + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + decay);
  const noise = noiseSource(kit, when, decay + 0.1);
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = crash ? 5200 : 6500;
  const band = ctx.createBiquadFilter();
  band.type = 'peaking';
  band.frequency.value = 8000;
  band.gain.value = 4;
  noise.connect(high).connect(band).connect(amp).connect(dest);
}

function drumClap(kit: VoiceKit, dest: AudioNode, when: number, velocity: number): void {
  const { ctx } = kit;
  for (let i = 0; i < 3; i += 1) {
    const start = when + i * 0.011;
    const noise = noiseSource(kit, start, 0.16);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1400;
    band.Q.value = 1.6;
    const amp = ctx.createGain();
    const peak = (i === 2 ? 0.24 : 0.12) * velocity;
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(peak, start + 0.002);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + (i === 2 ? 0.19 : 0.05));
    noise.connect(band).connect(amp).connect(dest);
  }
}

function drumTom(kit: VoiceKit, dest: AudioNode, when: number, velocity: number, midi: number): void {
  const { ctx } = kit;
  const freq = midiToFreq(midi);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.linearRampToValueAtTime(0.27 * velocity, when + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.28);
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq * 1.9, when);
  osc.frequency.exponentialRampToValueAtTime(freq, when + 0.08);
  osc.connect(amp).connect(dest);
  osc.start(when);
  osc.stop(when + 0.3);
}

function playDrum(kit: VoiceKit, dest: AudioNode, midi: number, when: number, velocity: number): void {
  if (midi === 36) drumKick(kit, dest, when, velocity);
  else if (midi === 38) drumSnare(kit, dest, when, velocity);
  else if (midi === 37) {
    const noise = noiseSource(kit, when, 0.05);
    const filter = kit.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2400;
    const amp = kit.ctx.createGain();
    amp.gain.setValueAtTime(0.18 * velocity, when);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    noise.connect(filter).connect(amp).connect(dest);
  } else if (midi === 39) drumClap(kit, dest, when, velocity);
  else if (midi === 42) drumHat(kit, dest, when, velocity, false);
  else if (midi === 44) drumHat(kit, dest, when, velocity * 0.6, false);
  else if (midi === 46) drumHat(kit, dest, when, velocity, true);
  else if (midi === 49) drumCymbal(kit, dest, when, velocity, true);
  else if (midi === 51) drumCymbal(kit, dest, when, velocity, false);
  else if (midi === 70) {
    const noise = noiseSource(kit, when, 0.08);
    const filter = kit.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 5800;
    const amp = kit.ctx.createGain();
    amp.gain.setValueAtTime(0.001, when);
    amp.gain.linearRampToValueAtTime(0.06 * velocity, when + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.075);
    noise.connect(filter).connect(amp).connect(dest);
  } else if (midi >= 45 && midi <= 50) {
    drumTom(kit, dest, when, velocity, midi);
  } else {
    drumSnare(kit, dest, when, velocity, true);
  }
}

export function playVoice(
  kit: VoiceKit,
  destination: AudioNode,
  instrument: InstrumentId,
  midi: number,
  when: number,
  duration: number,
  velocity: number,
): void {
  const safeWhen = Math.max(0, when);
  const gain = velocity <= 0 ? 0 : Math.max(0.05, Math.min(1, velocity));
  switch (instrument) {
    case 'piano':
      playPiano(kit, destination, midi, safeWhen, duration, gain);
      break;
    case 'epiano':
      playEPiano(kit, destination, midi, safeWhen, duration, gain);
      break;
    case 'guitar':
      playGuitar(kit, destination, midi, safeWhen, duration, gain);
      break;
    case 'bass':
      playBass(kit, destination, midi, safeWhen, duration, gain);
      break;
    case 'strings':
      playStringsLike(kit, destination, midi, safeWhen, duration, gain, {
        attack: 0.28,
        release: 0.5,
        cutoff: 2600,
        peak: 0.055,
        detune: 7,
        sub: false,
      });
      break;
    case 'pad':
      playStringsLike(kit, destination, midi, safeWhen, duration, gain, {
        attack: 0.55,
        release: 1.1,
        cutoff: 1500,
        peak: 0.045,
        detune: 11,
        sub: true,
      });
      break;
    case 'lead':
      playLead(kit, destination, midi, safeWhen, duration, gain);
      break;
    case 'pluck':
      playPluck(kit, destination, midi, safeWhen, duration, gain);
      break;
    case 'organ':
      playOrgan(kit, destination, midi, safeWhen, duration, gain);
      break;
    case 'bells':
      playBells(kit, destination, midi, safeWhen, duration, gain);
      break;
    case 'drums':
      playDrum(kit, destination, midi, safeWhen, gain);
      break;
    default:
      break;
  }
}
