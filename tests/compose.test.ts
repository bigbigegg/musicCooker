import { describe, expect, it } from 'vitest';
import { buildArrangement, arrangementToProject, createDemoProject, STYLE_RECIPES } from '../src/lib/styles';
import { renderPart, type RenderContext } from '../src/lib/compose';
import { flattenNotes } from '../src/lib/project';
import { beatsPerBar } from '../src/types';

function demoContext(): RenderContext {
  return {
    keyRoot: 'C',
    keyMode: 'major',
    timeSignature: [4, 4],
    style: 'pop',
    swing: 0,
    humanize: 0,
    chordAtBar: (bar) => (bar % 2 === 1 ? 'C' : 'Am'),
  };
}

describe('编曲生成', () => {
  it('每个风格都能生成结构完整的项目', () => {
    for (const recipe of Object.values(STYLE_RECIPES)) {
      const arrangement = buildArrangement(recipe.id, { bars: 8 });
      expect(arrangement.bars).toBe(8);
      expect(arrangement.parts.length).toBeGreaterThan(0);
      const project = arrangementToProject(arrangement);
      expect(project.tracks.length).toBeGreaterThan(0);
      expect(project.chords.length).toBe(8);
      const totalNotes = project.tracks.reduce(
        (sum, track) => sum + track.clips.reduce((clipSum, clip) => clipSum + clip.notes.length, 0),
        0,
      );
      expect(totalNotes).toBeGreaterThan(8);
      expect(project.sections.length).toBeGreaterThan(0);
      for (const track of project.tracks) {
        for (const clip of track.clips) {
          expect(clip.length).toBeGreaterThan(0);
          for (const note of clip.notes) {
            expect(note.start).toBeGreaterThanOrEqual(0);
            expect(note.start).toBeLessThan(clip.length);
            expect(note.duration).toBeGreaterThan(0);
            expect(note.pitch).toBeGreaterThanOrEqual(20);
            expect(note.pitch).toBeLessThanOrEqual(105);
          }
        }
      }
    }
  });

  it('每个小节都有和弦，并随调性转调', () => {
    const arrangement = buildArrangement('pop', { bars: 8, keyRoot: 'D', keyMode: 'major' });
    expect(arrangement.keyRoot).toBe('D');
    expect(arrangement.chordByBar[0]).toBe('D');
    expect(arrangement.chordByBar[1]).toBe('A');
    expect(arrangement.chordByBar[2]).toBe('Bm');
    expect(arrangement.chordByBar[3]).toBe('G');
    expect(arrangement.chordByBar.length).toBe(8);
  });

  it('速度和长度可覆盖', () => {
    const arrangement = buildArrangement('edm', { bpm: 140, bars: 12 });
    expect(arrangement.bpm).toBe(140);
    expect(arrangement.bars).toBe(12);
    expect(arrangementToProject(arrangement).bpm).toBe(140);
  });

  it('指定乐器时只生成该乐器', () => {
    const arrangement = buildArrangement('lofi', { bars: 8, instruments: ['drums'] });
    const project = arrangementToProject(arrangement);
    expect(project.tracks.map((track) => track.instrument)).toEqual(['drums']);
  });

  it('同一 seed 渲染结果稳定', () => {
    const ctx = demoContext();
    const a = renderPart(
      { role: 'chords', instrument: 'piano', startBar: 1, bars: 4, pattern: 'syncopated', seed: 'stable' },
      ctx,
    );
    const b = renderPart(
      { role: 'chords', instrument: 'piano', startBar: 1, bars: 4, pattern: 'syncopated', seed: 'stable' },
      ctx,
    );
    const strip = (notes: typeof a.notes) => notes.map((n) => [n.pitch, n.start, n.duration]);
    expect(strip(a.notes)).toEqual(strip(b.notes));
  });

  it('非首段片段的音符铺满整个片段，而不是挤在开头', () => {
    const ctx = demoContext();
    const part = renderPart(
      { role: 'chords', instrument: 'piano', startBar: 5, bars: 4, pattern: 'arp8', seed: 7 },
      ctx,
    );
    const starts = [...new Set(part.notes.map((note) => Math.round(note.start * 4) / 4))];
    expect(starts.length).toBeGreaterThan(8);
    const maxStart = Math.max(...part.notes.map((note) => note.start));
    expect(maxStart).toBeGreaterThan(part.clipLength - 2);
    expect(part.notes.every((note) => note.start >= 0 && note.start < part.clipLength)).toBe(true);
  });

  it('局部生成只落在指定小节范围', () => {
    const ctx = demoContext();
    const part = renderPart(
      { role: 'bass', instrument: 'bass', startBar: 5, bars: 2, pattern: 'root5', seed: 1 },
      ctx,
    );
    expect(part.clipStart).toBe(16);
    expect(part.clipLength).toBe(8);
    for (const note of part.notes) {
      expect(note.start).toBeGreaterThanOrEqual(0);
      expect(note.start).toBeLessThan(8);
    }
  });

  it('鼓组音符落在 GM 打击乐范围', () => {
    const part = renderPart(
      { role: 'drums', instrument: 'drums', startBar: 1, bars: 4, pattern: 'pop', seed: 2 },
      demoContext(),
    );
    expect(part.notes.length).toBeGreaterThan(20);
    for (const note of part.notes) {
      expect(note.pitch).toBeGreaterThanOrEqual(35);
      expect(note.pitch).toBeLessThanOrEqual(81);
    }
  });

  it('示例项目包含可播放的音符', () => {
    const project = createDemoProject();
    expect(project.name).toContain('Lo-fi');
    expect(project.tracks.length).toBeGreaterThanOrEqual(4);
    expect(flattenNotes(project).length).toBeGreaterThan(60);
    expect(project.chords.length).toBe(16);
    expect(project.bars * beatsPerBar(project.timeSignature)).toBe(64);
  });
});
