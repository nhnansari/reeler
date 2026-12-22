import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuid } from 'uuid';
import {
  ASSETS_DIR,
  AssetCategory,
  MediaItem,
  ReusableAsset,
  addAssetItem,
  addMediaItem,
  getAssetById,
  getAssets,
  getMediaById,
  getStore,
  updateAssetItem,
  urlForFile,
} from '../config/store.js';

export const ASSET_CATEGORIES: AssetCategory[] = [
  'b-roll',
  'reaction',
  'sfx',
  'music',
  'overlay',
  'meme',
  'intro',
  'outro',
  'other',
];

export function normalizeCategory(raw?: string): AssetCategory {
  const val = (raw || '').trim().toLowerCase() as AssetCategory;
  return ASSET_CATEGORIES.includes(val) ? val : 'other';
}

export function normalizeTags(raw?: string[] | string): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of list) {
    const clean = String(entry).trim().toLowerCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export interface SearchAssetsOptions {
  query?: string;
  category?: AssetCategory;
  type?: 'video' | 'audio' | 'image';
  tags?: string[];
  limit?: number;
}

export function searchAssets(options: SearchAssetsOptions = {}): ReusableAsset[] {
  const query = (options.query || '').trim().toLowerCase();
  const filterTags = normalizeTags(options.tags);
  const limit = Math.min(100, Math.max(1, options.limit ?? 30));

  let candidates = getAssets().filter((asset) => {
    if (options.category && asset.category !== options.category) return false;
    if (options.type && asset.type !== options.type) return false;
    if (filterTags.length > 0) {
      const assetTagSet = new Set(asset.tags.map((t) => t.toLowerCase()));
      if (!filterTags.some((t) => assetTagSet.has(t))) return false;
    }
    return true;
  });

  if (!query) {
    return candidates
      .slice()
      .sort((a, b) => b.usageCount - a.usageCount || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }

  const tokens = query.split(/\s+/).filter(Boolean);
  const scored: Array<{ asset: ReusableAsset; score: number }> = [];

  for (const asset of candidates) {
    const nameLower = asset.name.toLowerCase();
    const descLower = asset.description.toLowerCase();
    const catLower = asset.category.toLowerCase();
    const tagsLower = asset.tags.map((t) => t.toLowerCase());
    const sourceLower = (asset.sourceUrl || '').toLowerCase();

    let score = 0;
    if (nameLower === query) score += 20;
    else if (nameLower.includes(query)) score += 10;
    if (descLower.includes(query)) score += 6;
    if (tagsLower.some((t) => t === query)) score += 12;

    let tokenHits = 0;
    for (const tok of tokens) {
      let hit = false;
      if (nameLower.includes(tok)) {
        score += 5;
        hit = true;
      }
      if (tagsLower.some((t) => t.includes(tok))) {
        score += 4;
        hit = true;
      }
      if (descLower.includes(tok)) {
        score += 2;
        hit = true;
      }
      if (catLower.includes(tok)) {
        score += 3;
        hit = true;
      }
      if (sourceLower && sourceLower.includes(tok)) {
        score += 2;
        hit = true;
      }
      if (hit) tokenHits += 1;
    }

    if (tokenHits > 0) {
      if (tokenHits === tokens.length) score += 5;
      score += Math.min(3, asset.usageCount * 0.25);
      scored.push({ asset, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || b.asset.usageCount - a.asset.usageCount)
    .slice(0, limit)
    .map((entry) => entry.asset);
}

export function findAssetBySourceUrl(
  url: string,
  type?: 'video' | 'audio' | 'image',
): ReusableAsset | undefined {
  const cleanUrl = url.trim();
  if (!cleanUrl) return undefined;
  return getAssets().find(
    (a) =>
      a.sourceUrl === cleanUrl &&
      (!type || a.type === type) &&
      fs.existsSync(a.filePath),
  );
}

export function saveMediaToAssets(options: {
  mediaId: string;
  name?: string;
  description?: string;
  category?: string;
  tags?: string[] | string;
  sourceUrl?: string;
}): { asset: ReusableAsset; alreadyExisted: boolean } {
  const src = getMediaById(options.mediaId);
  if (!src) {
    throw new Error(`Media not found: ${options.mediaId}`);
  }
  if (!fs.existsSync(src.filePath)) {
    throw new Error(`Source media file is missing on disk: ${src.name}`);
  }

  const inferredSourceUrl =
    options.sourceUrl?.trim() ||
    (typeof src.meta?.sourceUrl === 'string' ? src.meta.sourceUrl : undefined);

  // If this media was already loaded from an asset or matches an existing asset with same sourceUrl & type, return it
  if (typeof src.meta?.assetId === 'string') {
    const linked = getAssetById(src.meta.assetId);
    if (linked && fs.existsSync(linked.filePath)) {
      return { asset: linked, alreadyExisted: true };
    }
  }
  if (inferredSourceUrl) {
    const existing = findAssetBySourceUrl(inferredSourceUrl, src.type);
    if (existing) {
      return { asset: existing, alreadyExisted: true };
    }
  }

  const id = uuid();
  const ext = path.extname(src.filename || src.filePath) || (src.type === 'audio' ? '.mp3' : src.type === 'image' ? '.png' : '.mp4');
  const filename = `${id}${ext}`;
  const destPath = path.join(ASSETS_DIR, filename);

  fs.copyFileSync(src.filePath, destPath);
  const stat = fs.statSync(destPath);
  const now = new Date().toISOString();

  const asset = addAssetItem({
    id,
    name: (options.name || src.name || `Asset ${id.slice(0, 6)}`).trim(),
    description: (options.description || '').trim(),
    category: normalizeCategory(options.category),
    tags: normalizeTags(options.tags),
    type: src.type,
    filename,
    url: urlForFile(destPath),
    filePath: destPath,
    duration: src.duration,
    width: src.width,
    height: src.height,
    size: stat.size,
    sourceUrl: inferredSourceUrl,
    usageCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  return { asset, alreadyExisted: false };
}

export function useAssetInProject(
  assetId: string,
  name?: string,
): { mediaItem: MediaItem; asset: ReusableAsset; reusedExistingMedia: boolean } {
  const asset = getAssetById(assetId);
  if (!asset) {
    throw new Error(`Reusable asset not found: ${assetId}`);
  }
  if (!fs.existsSync(asset.filePath)) {
    throw new Error(`Asset file is missing on disk: ${asset.name}`);
  }

  const now = new Date().toISOString();
  const updatedAsset =
    updateAssetItem(asset.id, {
      usageCount: asset.usageCount + 1,
      lastUsedAt: now,
    }) || asset;

  // Reuse existing project MediaItem if this asset is already loaded in the project
  const existingMedia = getStore().media.find(
    (m) => m.meta?.assetId === asset.id && fs.existsSync(m.filePath),
  );
  if (existingMedia) {
    return {
      mediaItem: existingMedia,
      asset: updatedAsset,
      reusedExistingMedia: true,
    };
  }

  const mediaItem = addMediaItem({
    id: uuid(),
    name: (name || asset.name).trim(),
    filename: asset.filename,
    url: asset.url,
    filePath: asset.filePath,
    type: asset.type,
    source: 'upload',
    duration: asset.duration,
    width: asset.width,
    height: asset.height,
    size: asset.size,
    createdAt: now,
    meta: {
      assetId: asset.id,
      category: asset.category,
      sourceUrl: asset.sourceUrl,
    },
  });

  return {
    mediaItem,
    asset: updatedAsset,
    reusedExistingMedia: false,
  };
}
