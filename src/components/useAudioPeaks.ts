import { useEffect, useState } from 'react';
import { computePeaks, decodeAsset, getSharedAudioContext } from '../audio/assets';
import { WAVEFORM_BUCKETS } from '../audio/waveform';

const cache = new Map<string, Float32Array>();

export function useAudioPeaks(assetId: string, buckets = WAVEFORM_BUCKETS): Float32Array | null {
  const cacheKey = `${assetId}:${buckets}`;
  const [peaks, setPeaks] = useState<Float32Array | null>(() => cache.get(cacheKey) ?? null);

  useEffect(() => {
    let cancelled = false;
    const cached = cache.get(cacheKey);
    if (cached) {
      setPeaks(cached);
      return;
    }
    setPeaks(null);
    void decodeAsset(getSharedAudioContext(), assetId)
      .then((buffer) => {
        const next = computePeaks(buffer, buckets);
        cache.set(cacheKey, next);
        if (!cancelled) setPeaks(next);
      })
      .catch(() => {
        if (!cancelled) setPeaks(null);
      });
    return () => {
      cancelled = true;
    };
  }, [assetId, buckets]);

  return peaks;
}