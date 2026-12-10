import { describe, expect, it } from 'vitest';
import {
  bassPitch,
  chordPitchClasses,
  degreeToMidi,
  mod,
  parseChord,
  scalePitches,
  transposeChord,
  voiceChord,
} from '../src/lib/theory';

describe('和弦解析', () => {
  it('解析三和弦', () => {
    const chord = parseChord('C');
    expect(chord?.rootPc).toBe(0);
    expect(chord?.intervals).toEqual([0, 4, 7]);
  });

  it('解析扩展和弦与变化音', () => {
    const chord = parseChord('F#m7b5');
    expect(chord?.rootPc).toBe(6);
    expect(chord?.intervals).toEqual([0, 3, 6, 10]);
    expect(chord?.symbol).toBe('F#m7b5');
  });

  it('解析降号与十三和弦', () => {
    const chord = parseChord('Bb13');
    expect(chord?.rootPc).toBe(10);
    expect(chord?.intervals).toContain(21);
    expect(chord?.symbol).toBe('Bb13');
  });

  it('解析斜杠低音', () => {
    const chord = parseChord('G7/B');
    expect(chord?.bassPc).toBe(11);
    expect(chord?.intervals).toEqual([0, 4, 7, 10]);
  });

  it('兼容常见别名', () => {
    expect(parseChord('Cmaj7')?.intervals).toEqual([0, 4, 7, 11]);
    expect(parseChord('CM7')?.intervals).toEqual([0, 4, 7, 11]);
    expect(parseChord('Dmin')?.intervals).toEqual([0, 3, 7]);
    expect(parseChord('E♭m9')?.rootPc).toBe(3);
    expect(parseChord('Fø7')?.intervals).toEqual([0, 3, 6, 10]);
    expect(parseChord('Cmadd9')?.symbol).toBe('Cmadd9');
  });

  it('拒绝非法输入', () => {
    expect(parseChord('N.C.')).toBeNull();
    expect(parseChord('')).toBeNull();
    expect(parseChord('H7')).toBeNull();
  });
});

describe('声部排列', () => {
  it('输出落在音域内', () => {
    const voicing = voiceChord('Cmaj9', null, 48, 76, 4);
    expect(voicing.length).toBeGreaterThanOrEqual(3);
    expect(voicing.length).toBeLessThanOrEqual(4);
    for (const pitch of voicing) {
      expect(pitch).toBeGreaterThanOrEqual(48);
      expect(pitch).toBeLessThanOrEqual(76);
    }
  });

  it('无历史时低音为根音', () => {
    const voicing = voiceChord('Am7', null, 48, 76, 4);
    expect(mod(voicing[0], 12)).toBe(9);
  });

  it('和弦音都来自和弦', () => {
    const voicing = voiceChord('Dm9', null, 48, 76, 5);
    const pcs = new Set(chordPitchClasses('Dm9'));
    for (const pitch of voicing) {
      expect(pcs.has(mod(pitch, 12))).toBe(true);
    }
  });

  it('声部连接保持平滑', () => {
    let prev = voiceChord('C', null, 48, 76, 4);
    let total = 0;
    let count = 0;
    for (const symbol of ['F', 'G', 'Am', 'F', 'G', 'C']) {
      const next = voiceChord(symbol, prev, 48, 76, 4);
      for (const p of next) {
        let nearest = 48;
        for (const q of prev) nearest = Math.min(nearest, Math.abs(p - q));
        total += nearest;
        count += 1;
      }
      prev = next;
    }
    expect(total / count).toBeLessThan(8);
  });

  it('低音支持转位', () => {
    expect(mod(bassPitch('C/E', 2), 12)).toBe(4);
    expect(mod(bassPitch('G7/B', 2), 12)).toBe(11);
  });
});

describe('音阶', () => {
  it('大调音阶', () => {
    const pitches = scalePitches('C', 'major', 60, 72);
    expect(pitches).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
  });

  it('自然小调', () => {
    const pitches = scalePitches('A', 'minor', 57, 69);
    expect(pitches).toEqual([57, 59, 60, 62, 64, 65, 67, 69]);
  });

  it('级数映射', () => {
    expect(degreeToMidi('C', 'major', 0, 4)).toBe(60);
    expect(degreeToMidi('C', 'major', 4, 4)).toBe(67);
    expect(degreeToMidi('C', 'major', 7, 4)).toBe(72);
  });

  it('转调', () => {
    expect(transposeChord('C#m7', 1)).toBe('Dm7');
    expect(transposeChord('Am7', 3, true)).toBe('Cm7');
    expect(transposeChord('Bb13', -2, false)).toBe('G#13');
  });
});
