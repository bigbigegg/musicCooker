export function resolveAssetPath(root: string, assetId: string): string | null;

export const ASSET_PATH_PREFIX: '/api/assets/';

export type ParsedAssetId = { assetId: string } | { error: 'bad-encoding' };

export function parseAssetIdFromRawPath(rawUrl: string): ParsedAssetId | null;
