const bufferCache = new Map<string, Promise<ArrayBuffer>>();
const decodedCache = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer>>>();
let sharedCtx: AudioContext | null = null;

export function assetUrl(assetId: string): string {
  return `/api/assets/${assetId.split('/').map(encodeURIComponent).join('/')}`;
}

export function getSharedAudioContext(): AudioContext {
  if (!sharedCtx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

export async function fetchAssetArrayBuffer(assetId: string): Promise<ArrayBuffer> {
  const cached = bufferCache.get(assetId);
  if (cached) return cached;
  const promise = fetch(assetUrl(assetId)).then(async (response) => {
    if (!response.ok) throw new Error(`音频加载失败：${response.status}`);
    return response.arrayBuffer();
  });
  bufferCache.set(assetId, promise);
  promise.catch(() => bufferCache.delete(assetId));
  return promise;
}

export async function decodeAsset(ctx: BaseAudioContext, assetId: string): Promise<AudioBuffer> {
  let perContext = decodedCache.get(ctx);
  if (!perContext) {
    perContext = new Map();
    decodedCache.set(ctx, perContext);
  }
  const cache = perContext;
  const cached = cache.get(assetId);
  if (cached) return cached;

  const promise = fetchAssetArrayBuffer(assetId).then((data) => ctx.decodeAudioData(data.slice(0)));
  cache.set(assetId, promise);
  promise.catch(() => cache.delete(assetId));
  return promise;
}

export function computePeaks(buffer: AudioBuffer, bucketCount = 600): Float32Array {
  const peaks = new Float32Array(bucketCount);
  const channel = buffer.getChannelData(0);
  if (channel.length === 0) return peaks;
  const step = Math.max(1, Math.floor(channel.length / bucketCount));
  for (let index = 0; index < bucketCount; index += 1) {
    let max = 0;
    const start = index * step;
    const end = Math.min(channel.length, start + step);
    for (let cursor = start; cursor < end; cursor += 1) {
      max = Math.max(max, Math.abs(channel[cursor]));
    }
    peaks[index] = max;
  }
  return peaks;
}