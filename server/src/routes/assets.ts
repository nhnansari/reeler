import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { v4 as uuid } from 'uuid';
import {
  ASSETS_DIR,
  AssetCategory,
  addAssetItem,
  getAssetById,
  removeAssetItem,
  updateAssetItem,
  urlForFile,
} from '../config/store.js';
import { probeMedia } from '../services/ffmpeg.js';
import {
  ASSET_CATEGORIES,
  normalizeCategory,
  normalizeTags,
  saveMediaToAssets,
  searchAssets,
  useAssetInProject,
} from '../services/assets.js';

export const assetsRouter = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, ASSETS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.mp4';
    cb(null, `${uuid()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 },
});

assetsRouter.get('/', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const rawCategory = typeof req.query.category === 'string' ? req.query.category : undefined;
  const category = rawCategory && ASSET_CATEGORIES.includes(rawCategory as AssetCategory)
    ? (rawCategory as AssetCategory)
    : undefined;
  const rawType = typeof req.query.type === 'string' ? req.query.type : undefined;
  const type = rawType === 'video' || rawType === 'audio' || rawType === 'image' ? rawType : undefined;
  const tags = typeof req.query.tags === 'string' ? normalizeTags(req.query.tags) : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : undefined;

  const assets = searchAssets({ query: q, category, type, tags, limit });
  res.json({ assets });
});

assetsRouter.post('/upload', upload.single('file'), async (req, res) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file uploaded' });
      return;
    }

    const mime = file.mimetype || '';
    const type: 'video' | 'audio' | 'image' = mime.startsWith('audio/')
      ? 'audio'
      : mime.startsWith('image/')
        ? 'image'
        : 'video';

    const probe = type !== 'image'
      ? await probeMedia(file.path).catch(() => ({ duration: 0, width: 0, height: 0, hasAudio: false, codec: 'unknown' }))
      : { duration: 0, width: 0, height: 0, hasAudio: false, codec: 'image' };

    const id = path.basename(file.filename, path.extname(file.filename));
    const now = new Date().toISOString();
    const asset = addAssetItem({
      id,
      name: (req.body?.name || file.originalname || `Asset ${id.slice(0, 6)}`).trim(),
      description: String(req.body?.description || '').trim(),
      category: normalizeCategory(req.body?.category),
      tags: normalizeTags(req.body?.tags),
      type,
      filename: file.filename,
      url: urlForFile(file.path),
      filePath: file.path,
      duration: probe.duration,
      width: probe.width,
      height: probe.height,
      size: file.size,
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    res.json({ asset });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

assetsRouter.post('/from-media', (req, res) => {
  try {
    const { mediaId, name, description, category, tags, sourceUrl } = req.body as {
      mediaId?: string;
      name?: string;
      description?: string;
      category?: string;
      tags?: string[] | string;
      sourceUrl?: string;
    };
    if (!mediaId || !mediaId.trim()) {
      res.status(400).json({ error: 'mediaId is required' });
      return;
    }
    const result = saveMediaToAssets({
      mediaId: mediaId.trim(),
      name,
      description,
      category,
      tags,
      sourceUrl,
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: msg });
  }
});

assetsRouter.post('/:id/use', (req, res) => {
  try {
    const { name } = (req.body || {}) as { name?: string };
    const result = useAssetInProject(req.params.id, name);
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(404).json({ error: msg });
  }
});

assetsRouter.patch('/:id', (req, res) => {
  const existing = getAssetById(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Asset not found' });
    return;
  }
  const { name, description, category, tags } = req.body as {
    name?: string;
    description?: string;
    category?: string;
    tags?: string[] | string;
  };
  const updated = updateAssetItem(req.params.id, {
    name: name !== undefined ? name.trim() || existing.name : undefined,
    description: description !== undefined ? description.trim() : undefined,
    category: category !== undefined ? normalizeCategory(category) : undefined,
    tags: tags !== undefined ? normalizeTags(tags) : undefined,
  });
  res.json({ asset: updated });
});

assetsRouter.delete('/:id', (req, res) => {
  const ok = removeAssetItem(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Asset not found' });
    return;
  }
  res.json({ ok: true });
});
