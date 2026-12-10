export const WAVEFORM_BUCKETS = 600;

/**
 * 取出片段实际发声区域对应的峰值切片。
 * offsetSeconds / lengthSeconds 是源文件时间轴上的窗口。
 */
export function sliceWaveform(
  peaks: Float32Array,
  offsetSeconds: number,
  lengthSeconds: number,
  sourceDuration: number,
): Float32Array {
  if (peaks.length === 0) return peaks;
  const duration = sourceDuration > 0 ? sourceDuration : lengthSeconds;
  if (!(duration > 0)) return peaks;
  const startFrac = Math.min(Math.max(offsetSeconds / duration, 0), 1);
  const endFrac = Math.min(Math.max((offsetSeconds + Math.max(lengthSeconds, 0)) / duration, 0), 1);
  const start = Math.min(Math.floor(startFrac * peaks.length), peaks.length - 1);
  const end = Math.max(Math.ceil(endFrac * peaks.length), start + 1);
  return peaks.subarray(start, Math.min(end, peaks.length));
}
