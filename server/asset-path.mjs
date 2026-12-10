import path from 'node:path';

/**
 * Resolve an asset id under root, rejecting absolute paths, traversal,
 * empty segments and anything outside root.
 * @param {string} root
 * @param {string} assetId
 * @returns {string | null}
 */
export function resolveAssetPath(root, assetId) {
  if (typeof assetId !== 'string' || !assetId.trim()) return null;
  const normalized = assetId.split(String.fromCharCode(92)).join('/');
  if (normalized.startsWith('/') || normalized.includes('\0')) return null;
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return null;
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, normalized);
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) return null;
  return resolved;
}

export const ASSET_PATH_PREFIX = '/api/assets/';

/**
 * Extract the asset id from a raw request URL without letting URL parsing
 * normalize `..` segments away. Literal traversal is preserved so that
 * `resolveAssetPath` can reject it.
 * @param {string} rawUrl
 * @returns {{ assetId: string } | { error: 'bad-encoding' } | null}
 */
export function parseAssetIdFromRawPath(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const queryIndex = rawUrl.indexOf('?');
  const rawPath = queryIndex === -1 ? rawUrl : rawUrl.slice(0, queryIndex);
  if (!rawPath.startsWith(ASSET_PATH_PREFIX)) return null;
  try {
    return { assetId: decodeURIComponent(rawPath.slice(ASSET_PATH_PREFIX.length)) };
  } catch {
    return { error: 'bad-encoding' };
  }
}
