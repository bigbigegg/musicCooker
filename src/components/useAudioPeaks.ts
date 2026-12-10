import { useEffect, useState } from 'react';
import { computePeaks, decodeAsset, getSharedAudioContext } from '../audio/assets';
import { WAVEFORM_BUCKETS } from '../audio/waveform';

const cache = new Map<string, Float32Array>();

export function useAudioPeaks(
  assetId: string,
  buckets = WAVEFORM_BUCKETS,
): { peaks: Float32Array | null; error: boolean } {
  const cacheKey = `${assetId}:${buckets}`;
  const [result, setResult] = useState<{ peaks: Float32Array | null; error: boolean }>(() => ({
    peaks: cache.get(cacheKey) ?? null,
    error: false,
  }));

  useEffect(() => {
    let cancelled = false;
    const cached = cache.get(cacheKey);
    if (cached) {
      setResult({ peaks: cached, error: false });
      return;
    }
    setResult({ peaks: null, error: false });
    void decodeAsset(getSharedAudioContext(), assetId)
      .then((buffer) => {
        const next = computePeaks(buffer, buckets);
        cache.set(cacheKey, next);
        if (!cancelled) setResult({ peaks: next, error: false });
      })
      .catch(() => {
        if (!cancelled) setResult({ peaks: null, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [assetId, buckets]);

  return result;
}
