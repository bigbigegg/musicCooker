import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAssetPath } from '../server/asset-path.mjs';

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