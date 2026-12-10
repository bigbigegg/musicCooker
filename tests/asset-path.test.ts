import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAssetIdFromRawPath, resolveAssetPath } from '../server/asset-path.mjs';

const root = path.resolve('/tmp/musiccooker-test');

describe('resolveAssetPath', () => {
  it('accepts nested relative ids', () => {
    expect(resolveAssetPath(root, 'imports/a/vocals.wav')).toBe(
      path.join(root, 'imports/a/vocals.wav'),
    );
  });

  it('rejects traversal and absolute paths', () => {
    expect(resolveAssetPath(root, '../secret.wav')).toBeNull();
    expect(resolveAssetPath(root, 'a/../../b.wav')).toBeNull();
    expect(resolveAssetPath(root, '/etc/passwd')).toBeNull();
  });

  it('rejects empty segments and empty ids', () => {
    expect(resolveAssetPath(root, '')).toBeNull();
    expect(resolveAssetPath(root, 'a//b.wav')).toBeNull();
    expect(resolveAssetPath(root, 'a/./b.wav')).toBeNull();
  });
});

describe('parseAssetIdFromRawPath', () => {
  it('extracts asset ids and ignores the query string', () => {
    expect(parseAssetIdFromRawPath('/api/assets/imports/x/v.wav?download=1')).toEqual({
      assetId: 'imports/x/v.wav',
    });
  });

  it('keeps literal traversal segments for the resolver to reject', () => {
    const parsed = parseAssetIdFromRawPath('/api/assets/../../etc/passwd');
    expect(parsed).toEqual({ assetId: '../../etc/passwd' });
    if (parsed && 'assetId' in parsed) {
      expect(resolveAssetPath(root, parsed.assetId)).toBeNull();
    }
  });

  it('decodes encoded traversal so the resolver still rejects it', () => {
    const parsed = parseAssetIdFromRawPath('/api/assets/..%2f..%2fetc%2fpasswd');
    expect(parsed).toEqual({ assetId: '../../etc/passwd' });
    if (parsed && 'assetId' in parsed) {
      expect(resolveAssetPath(root, parsed.assetId)).toBeNull();
    }
  });

  it('returns bad-encoding for malformed percent escapes', () => {
    expect(parseAssetIdFromRawPath('/api/assets/%')).toEqual({ error: 'bad-encoding' });
  });

  it('returns null for non-asset paths', () => {
    expect(parseAssetIdFromRawPath('/api/health')).toBeNull();
  });
});
