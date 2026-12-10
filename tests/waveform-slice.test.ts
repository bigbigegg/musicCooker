import { describe, expect, it } from 'vitest';
import { sliceWaveform, WAVEFORM_BUCKETS } from '../src/audio/waveform';

function peaks(count: number): Float32Array {
  return Float32Array.from({ length: count }, (_, index) => (index + 1) / count);
}

describe('sliceWaveform', () => {
  it('returns every peak for the full source window', () => {
    const source = peaks(8);
    const sliced = sliceWaveform(source, 0, 4, 4);
    expect(Array.from(sliced)).toEqual(Array.from(source));
  });

  it('offsets the window into the source peaks', () => {
    const source = peaks(8);
    const sliced = sliceWaveform(source, 2, 2, 4);
    expect(Array.from(sliced)).toEqual([0.625, 0.75, 0.875, 1]);
  });

  it('keeps only the visible slice when shorter than the remaining source', () => {
    const source = peaks(8);
    const sliced = sliceWaveform(source, 0, 2, 4);
    expect(sliced).toHaveLength(4);
    expect(Array.from(sliced)).toEqual([0.125, 0.25, 0.375, 0.5]);
  });

  it('clamps windows that run past the end of the source', () => {
    const source = peaks(8);
    expect(Array.from(sliceWaveform(source, 3, 2, 4))).toEqual([0.875, 1]);
    expect(Array.from(sliceWaveform(source, 6, 1, 4))).toEqual([1]);
  });

  it('returns empty input unchanged', () => {
    const source = new Float32Array(0);
    expect(sliceWaveform(source, 1, 2, 4)).toBe(source);
    expect(sliceWaveform(source, 1, 2, 4)).toHaveLength(0);
  });

  it('falls back without throwing for zero or negative durations', () => {
    const source = peaks(8);
    expect(() => sliceWaveform(source, 0, 0, 0)).not.toThrow();
    expect(Array.from(sliceWaveform(source, 0, 0, 0))).toEqual(Array.from(source));
    expect(() => sliceWaveform(source, 2, -1, 0)).not.toThrow();
    expect(Array.from(sliceWaveform(source, 2, -1, 0))).toEqual(Array.from(source));
  });

  it('exports the default bucket count', () => {
    expect(WAVEFORM_BUCKETS).toBe(600);
  });
});
