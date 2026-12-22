import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { v4 as uuid } from 'uuid';
import {
  UPLOADS_DIR,
  addMediaItem,
  getStore,
  removeMediaItem,
  urlForFile,
} from '../config/store.js';
import { probeMedia } from '../services/ffmpeg.js';
import {
  downloadClip,
  getDownloadJob,
  listDownloadJobs,
  pauseDownloadJob,
  removeDownloadJob,
  retryDownloadJob,
  searchClips,
  startDownloadJob,
} from '../services/downloader.js';

export const mediaRouter = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.mp4';
    cb(null, `${uuid()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 },
});

mediaRouter.get('/', (_req, res) => {
  res.json({ media: getStore().media });
});

mediaRouter.post('/upload', upload.single('file'), async (req, res) => {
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
    const item = addMediaItem({
      id,
      name: req.body?.name || file.originalname,
      filename: file.filename,
      url: urlForFile(file.path),
      filePath: file.path,
      type,
      source: 'upload',
      duration: probe.duration,
      width: probe.width,
      height: probe.height,
      size: file.size,
      createdAt: new Date().toISOString(),
    });

    res.json({ item });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

mediaRouter.post('/search', async (req, res) => {
  try {
    const { query, limit } = req.body as { query?: string; limit?: number };
    if (!query || !query.trim()) {
      res.status(400).json({ error: 'Query is required' });
      return;
    }
    const results = await searchClips(query.trim(), limit || 6);
    res.json({ results });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

mediaRouter.post('/download', async (req, res) => {
  try {
    const { url, name, startTime, endTime, audioOnly } = req.body as {
      url?: string;
      name?: string;
      startTime?: number;
      endTime?: number;
      audioOnly?: boolean;
    };
    if (!url || !url.trim()) {
      res.status(400).json({ error: 'URL is required' });
      return;
    }
    const item = await downloadClip({
      url: url.trim(),
      name,
      startTime,
      endTime,
      audioOnly,
    });
    res.json({ item });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

mediaRouter.get('/downloads', (_req, res) => {
  res.json({ downloads: listDownloadJobs() });
});

mediaRouter.get('/downloads/:id', (req, res) => {
  const job = getDownloadJob(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Download no longer exists' });
    return;
  }
  res.json({ job });
});

mediaRouter.post('/downloads', (req, res) => {
  try {
    const { url, name, startTime, endTime, audioOnly, thumbnail, duration } = req.body as {
      url?: string;
      name?: string;
      startTime?: number;
      endTime?: number;
      audioOnly?: boolean;
      thumbnail?: string;
      duration?: number;
    };
    if (!url || !url.trim()) {
      res.status(400).json({ error: 'URL is required' });
      return;
    }
    const job = startDownloadJob({
      url: url.trim(),
      name,
      startTime,
      endTime,
      audioOnly,
      thumbnail,
      duration,
    });
    res.json({ job });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: msg });
  }
});

mediaRouter.post('/downloads/:id/retry', (req, res) => {
  try {
    const job = retryDownloadJob(req.params.id);
    res.json({ job });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(404).json({ error: msg });
  }
});

mediaRouter.post('/downloads/:id/pause', (req, res) => {
  try {
    const job = pauseDownloadJob(req.params.id);
    res.json({ job });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(404).json({ error: msg });
  }
});

mediaRouter.delete('/downloads/:id', (req, res) => {
  const ok = removeDownloadJob(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Download job not found' });
    return;
  }
  res.json({ ok: true });
});

mediaRouter.delete('/:id', (req, res) => {
  const ok = removeMediaItem(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Media item not found' });
    return;
  }
  res.json({ ok: true });
});

mediaRouter.get('/:id/download', (req, res) => {
  const item = getStore().media.find((m) => m.id === req.params.id);
  if (!item || !fs.existsSync(item.filePath)) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  res.download(item.filePath, `${item.name.replace(/[^a-zA-Z0-9._-]/g, '_')}${path.extname(item.filename)}`);
});
