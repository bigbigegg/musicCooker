import { useEffect, useState } from 'react';
import { computePeaks, decodeAsset, getSharedAudioContext } from '../audio/assets';

const cache = new Map<string, Float32Array>();

export function useAudioPeaks(assetId: string, buckets = 600): Float32Array | null {
  const [peaks, setPeaks] = useState<Float32Array | null>(() => cache.get(assetId) ?? null);

  useEffect(() => {
    let cancelled = false;
    const cached = cache.get(assetId);
    if (cached) {
      setPeaks(cached);
      return;
    }
    setPeaks(null);
    void decodeAsset(getSharedAudioContext(), assetId)
      .then((buffer) => {
        const next = computePeaks(buffer, buckets);
        cache.set(assetId, next);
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