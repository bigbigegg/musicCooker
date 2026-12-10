/**
 * 实时播放引擎：带前瞻调度、循环、节拍器、单音试听。
 * 采用「每个播放会话一张独立混音总线」的方式，停止时快速淡出，
 * 避免旧音符继续发声或循环接缝处出现双击。
 */

import { beatsPerBar, INSTRUMENTS, totalBeats, type InstrumentId, type Project } from '../types';
import { flattenNotes, type FlatNote } from '../lib/project';
import { adjustAudioPlan, audioSignature, connectAudioPlan, limitAudioPlan, planAudioClip } from './audio-schedule';
import { decodeAsset } from './assets';
import {
  createMasterChain,
  createSession,
  createTrackBus,
  updateTrackBus,
  type MasterChain,
  type SessionChain,
  type TrackBus,
} from './graph';
import { createVoiceKit, playVoice, type VoiceKit } from './voices';
import { clamp } from '../lib/util';

const LOOKAHEAD_SECONDS = 0.32;
const CHUNK_BEATS = 0.25;

function lowerBound(notes: FlatNote[], beat: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (notes[mid].start < beat - 1e-5) low = mid + 1;
    else high = mid;
  }
  return low;
}

export class PlaybackEngine {
  onEnded: (() => void) | null = null;
  onPlayStateChange: ((playing: boolean) => void) | null = null;

  private ctx: AudioContext | null = null;
  private master: MasterChain | null = null;
  private kit: VoiceKit | null = null;
  private previewSession: SessionChain | null = null;
  private previewBus: TrackBus | null = null;
  private session: SessionChain | null = null;
  private buses = new Map<string, TrackBus>();
  private project: Project | null = null;
  private notes: FlatNote[] = [];
  private noteSignature = '';
  private audioSources: AudioBufferSourceNode[] = [];
  private audioSignatureValue = '';
  private bps = 1.5;
  private timer: number | null = null;
  private playing = false;
  private startBeat = 0;
  private startedAt = 0;
  private cursorBeat = 0;
  private cursorTime = 0;
  private noteIndex = 0;
  private nextClick = 0;
  private loop: { start: number; end: number } | null = null;
  private metronome = false;
  private pausedPosition = 0;

  get isPlaying(): boolean {
    return this.playing;
  }

  get audioState(): string {
    return this.ctx?.state ?? 'uninitialized';
  }

  /** 必须在一次用户手势里调用，解锁浏览器音频。 */
  unlock(): void {
    const ctx = this.ensureContext();
    void ctx.resume();
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor();
      this.master = createMasterChain(this.ctx, this.ctx.destination);
      this.kit = createVoiceKit(this.ctx);
      this.previewSession = createSession(this.ctx, this.master.master);
      this.previewBus = createTrackBus(this.ctx, this.previewSession, { volume: 0.9, pan: 0, reverb: 0.28 });
    }
    return this.ctx;
  }

  private noteSignatureOf(project: Project): string {
    let hash = 2166136261;
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        hash = Math.imul(hash ^ (Math.round(clip.start * 12) * 31 + Math.round(clip.length * 12)), 16777619);
        for (const note of clip.notes) {
          hash = Math.imul(
            hash ^
              (note.pitch * 131 +
                Math.round(note.start * 48) * 17 +
                Math.round(note.duration * 48) * 13 +
                Math.round(note.velocity * 100)),
            16777619,
          );
        }
      }
    }
    return [
      project.bpm,
      project.timeSignature.join('/'),
      project.tracks.map((track) => track.instrument).join(','),
      project.tracks.map((track) => track.clips.length).join(','),
      hash,
    ].join('|');
  }

  /** 项目变化：更新音符、音轨参数；结构变化时从当前位置无缝重启调度。 */
  setProject(project: Project): void {
    const previousNote = this.noteSignature;
    const previousAudio = this.audioSignatureValue;
    this.project = project;
    this.bps = project.bpm / 60;
    this.notes = flattenNotes(project);
    this.noteSignature = this.noteSignatureOf(project);
    this.audioSignatureValue = audioSignature(project);

    if (!this.playing) {
      if (this.session) this.updateBusParams();
      return;
    }
    if (this.noteSignature !== previousNote || this.audioSignatureValue !== previousAudio) {
      this.restartAt(this.getPosition());
    } else {
      this.updateBusParams();
    }
  }

  private updateBusParams(): void {
    if (!this.project) return;
    const allTracks = [...this.project.tracks, ...(this.project.audioTracks ?? [])];
    const anySolo = allTracks.some((track) => track.solo);
    for (const track of allTracks) {
      const bus = this.buses.get(track.id);
      if (bus) updateTrackBus(bus, track, anySolo);
    }
  }

  private destroySession(): void {
    for (const source of this.audioSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        /* 已停止 */
      }
    }
    this.audioSources = [];
    if (!this.session || !this.ctx) return;
    const session = this.session;
    this.session = null;
    session.mix.gain.cancelScheduledValues(this.ctx.currentTime);
    session.mix.gain.setTargetAtTime(0, this.ctx.currentTime, 0.012);
    setTimeout(() => {
      try {
        session.mix.disconnect();
        session.reverb.disconnect();
      } catch {
        /* 已断开 */
      }
    }, 150);
  }

  private buildSession(): void {
    if (!this.ctx || !this.master || !this.project) return;
    this.destroySession();
    const session = createSession(this.ctx, this.master.master);
    this.session = session;
    this.buses.clear();
    for (const track of this.project.tracks) {
      this.buses.set(
        track.id,
        createTrackBus(this.ctx, session, {
          volume: track.volume,
          pan: track.pan,
          reverb: INSTRUMENTS[track.instrument].reverb,
        }),
      );
    }
    for (const track of this.project.audioTracks ?? []) {
      this.buses.set(
        track.id,
        createTrackBus(this.ctx, session, {
          volume: track.volume,
          pan: track.pan,
          reverb: 0,
        }),
      );
    }
    this.updateBusParams();
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  start(fromBeat?: number): void {
    const ctx = this.ensureContext();
    if (!this.project) return;
    const project = this.project;
    const end = totalBeats(project);
    this.bps = project.bpm / 60;
    this.notes = flattenNotes(project);
    this.noteSignature = this.noteSignatureOf(project);
    this.buildSession();

    let startAt = fromBeat ?? this.pausedPosition;
    if (this.loop) {
      const length = this.loop.end - this.loop.start;
      if (startAt >= this.loop.end - 1e-6 || startAt < this.loop.start) {
        startAt = length > 0 ? this.loop.start + ((startAt - this.loop.start) % length + length) % length : 0;
      }
    }
    startAt = clamp(startAt, 0, Math.max(0, end - 0.02));
    this.startBeat = startAt;
    this.startedAt = ctx.currentTime + 0.05;
    this.cursorBeat = startAt;
    this.cursorTime = this.startedAt;
    this.noteIndex = lowerBound(this.notes, startAt);
    this.nextClick = Math.ceil(startAt - 1e-6);
    this.pausedPosition = startAt;
    this.playing = true;
    this.onPlayStateChange?.(true);
    this.clearTimer();
    this.timer = window.setInterval(() => this.tick(), 25);
    this.tick();
    const audioLimit = this.loop
      ? Math.max(0, ((this.loop.end - startAt) * 60) / project.bpm)
      : Infinity;
    this.scheduleAudio(startAt, this.startedAt, audioLimit);
  }

  private restartAt(position: number): void {
    const wasPlaying = this.playing;
    this.clearTimer();
    this.playing = false;
    this.destroySession();
    if (wasPlaying) this.start(position);
  }

  pause(): void {
    if (!this.playing) return;
    const position = this.getPosition();
    this.clearTimer();
    this.playing = false;
    this.pausedPosition = position;
    if (this.ctx && this.session) {
      this.session.mix.gain.cancelScheduledValues(this.ctx.currentTime);
      this.session.mix.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
    this.onPlayStateChange?.(false);
  }

  stop(): void {
    this.pause();
    this.pausedPosition = 0;
  }

  seek(beat: number): void {
    if (!this.project) return;
    const end = totalBeats(this.project);
    const target = clamp(beat, 0, end);
    this.pausedPosition = target;
    if (this.playing) this.start(target);
  }

  setLoop(loop: { start: number; end: number } | null): void {
    this.loop = loop;
    if (!this.project) return;
    if (this.playing) {
      const position = this.getPosition();
      const wrapped =
        loop && (position >= loop.end || position < loop.start)
          ? loop.start
          : position;
      this.start(wrapped);
    }
  }

  setMetronome(enabled: boolean): void {
    this.metronome = enabled;
  }

  setMasterVolume(volume: number): void {
    if (!this.master || !this.ctx) return;
    this.master.master.gain.setTargetAtTime(clamp(volume, 0, 1.2) * 0.82, this.ctx.currentTime, 0.03);
  }

  previewNote(instrument: InstrumentId, pitch: number, duration = 0.7, velocity = 0.75): void {
    const ctx = this.ensureContext();
    if (!this.kit || !this.previewBus) return;
    playVoice(this.kit, this.previewBus.input, instrument, pitch, ctx.currentTime + 0.01, duration, velocity);
  }

  getPosition(): number {
    if (!this.project) return 0;
    if (!this.playing || !this.ctx) return this.pausedPosition;
    const elapsed = Math.max(0, this.ctx.currentTime - this.startedAt);
    let beat = this.startBeat + elapsed * this.bps;
    if (this.loop) {
      const length = this.loop.end - this.loop.start;
      if (length > 0.001 && beat >= this.loop.end) {
        beat = this.loop.start + ((beat - this.loop.start) % length);
      }
    }
    return beat;
  }

  private tick(): void {
    if (!this.playing || !this.ctx || !this.project || !this.kit) return;
    const now = this.ctx.currentTime;
    const horizon = now + LOOKAHEAD_SECONDS;
    const end = totalBeats(this.project);
    const bpb = beatsPerBar(this.project.timeSignature);
    let guard = 0;

    while (this.cursorTime < horizon && guard < 400) {
      guard += 1;
      const chunkStartBeat = this.cursorBeat;
      const chunkEndBeat = chunkStartBeat + CHUNK_BEATS;
      while (this.noteIndex < this.notes.length && this.notes[this.noteIndex].start < chunkEndBeat - 1e-5) {
        const note = this.notes[this.noteIndex];
        this.noteIndex += 1;
        if (note.start < chunkStartBeat - 1e-5) continue;
        const bus = this.buses.get(note.trackId);
        if (!bus) continue;
        const when = this.cursorTime + Math.max(0, note.start - chunkStartBeat) / this.bps;
        playVoice(this.kit, bus.input, note.instrument, note.pitch, when, note.duration / this.bps, note.velocity);
      }

      if (this.metronome) {
        while (this.nextClick < chunkEndBeat - 1e-5) {
          const accent = Math.round(this.nextClick) % Math.max(1, Math.round(bpb)) === 0;
          const when = this.cursorTime + Math.max(0, this.nextClick - chunkStartBeat) / this.bps;
          this.click(when, accent);
          this.nextClick += 1;
        }
      } else {
        this.nextClick = Math.ceil(chunkEndBeat);
      }

      this.cursorBeat = chunkEndBeat;
      this.cursorTime += CHUNK_BEATS / this.bps;

      if (this.loop) {
        const loopStart = this.loop.start;
        const loopEnd = this.loop.end;
        if (this.cursorBeat >= loopEnd - 1e-5) {
          const overshoot = this.cursorBeat - loopEnd;
          const loopStartTime = this.cursorTime - overshoot / this.bps;
          this.cursorBeat = loopStart + overshoot;
          this.noteIndex = lowerBound(this.notes, loopStart);
          this.nextClick = Math.ceil(this.cursorBeat - 1e-6);
          this.scheduleAudio(
            loopStart,
            loopStartTime,
            ((loopEnd - loopStart) * 60) / this.project.bpm,
          );
        }
      } else if (this.cursorBeat > end) {
        this.finish();
        return;
      }
    }
  }

  private scheduleAudio(
    startBeat: number,
    startedAt = this.startedAt,
    maxOutputSeconds = Infinity,
  ): void {
    if (!this.ctx || !this.project) return;
    const ctx = this.ctx;
    const session = this.session;
    const bpm = this.project.bpm;

    for (const track of this.project.audioTracks ?? []) {
      const bus = this.buses.get(track.id);
      if (!bus) continue;
      for (const clip of track.clips) {
        const base = planAudioClip(clip, bpm, startBeat);
        const limited = base ? limitAudioPlan(base, maxOutputSeconds) : null;
        if (!limited) continue;
        void decodeAsset(ctx, clip.assetId)
          .then((buffer) => {
            if (!this.playing || this.session !== session || this.ctx !== ctx) return;
            const target = startedAt + limited.when;
            const now = ctx.currentTime + 0.02;
            const startAt = Math.max(target, now);
            const plan = adjustAudioPlan(limited, startAt - target);
            if (!plan) return;
            const source = connectAudioPlan(ctx, bus.input, buffer, plan, startAt);
            this.audioSources.push(source);
            source.onended = () => {
              this.audioSources = this.audioSources.filter((item) => item !== source);
              try {
                source.disconnect();
              } catch {
                /* 已断开 */
              }
            };
          })
          .catch(() => {
            /* 资产缺失：静音跳过 */
          });
      }
    }
  }

  private finish(): void {
    this.clearTimer();
    this.playing = false;
    this.pausedPosition = 0;
    if (this.ctx && this.session) {
      const now = this.ctx.currentTime;
      this.session.mix.gain.setTargetAtTime(0, now + 0.2, 0.12);
    }
    this.onPlayStateChange?.(false);
    this.onEnded?.();
  }

  private click(when: number, accent: boolean): void {
    if (!this.ctx || !this.session) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = accent ? 1580 : 1046;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(accent ? 0.1 : 0.055, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.055);
    osc.connect(gain).connect(this.session.mix);
    osc.start(when);
    osc.stop(when + 0.07);
  }

  dispose(): void {
    this.clearTimer();
    this.playing = false;
    this.destroySession();
    if (this.previewSession) {
      try {
        this.previewSession.mix.disconnect();
      } catch {
        /* noop */
      }
    }
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
    this.master = null;
    this.kit = null;
    this.previewSession = null;
    this.previewBus = null;
  }
}

export const playbackEngine = new PlaybackEngine();
