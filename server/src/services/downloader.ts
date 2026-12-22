import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { v4 as uuid } from 'uuid';
import { DOWNLOADS_DIR, TEMP_DIR, addMediaItem, MediaItem, urlForFile } from '../config/store.js';
import { probeMedia, runCommand, trimVideo } from './ffmpeg.js';

export interface SearchClipResult {
  id?: string;
  title: string;
  url: string;
  duration: number;
  uploader?: string;
  thumbnail?: string;
  viewCount?: number;
}

function assertHttpUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported');
  }
  return parsed.toString();
}

export async function searchClips(query: string, limit = 12): Promise<SearchClipResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) throw new Error('Search query cannot be empty');
  const count = Math.min(24, Math.max(1, limit));
  const { stdout } = await runCommand('python', [
    '-m', 'yt_dlp',
    '--dump-json',
    '--flat-playlist',
    '--no-warnings',
    '--',
    `ytsearch${count}:${cleanQuery}`,
  ], 60_000);

  const results: SearchClipResult[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const item = JSON.parse(trimmed) as {
        id?: string;
        title?: string;
        url?: string;
        webpage_url?: string;
        duration?: number;
        uploader?: string;
        channel?: string;
        thumbnail?: string;
        thumbnails?: Array<{ url?: string; width?: number; height?: number }>;
        view_count?: number;
      };
      const videoUrl =
        item.webpage_url ||
        (item.url?.startsWith('http') ? item.url : item.id ? `https://www.youtube.com/watch?v=${item.id}` : '');
      const bestThumb =
        item.thumbnail ||
        (Array.isArray(item.thumbnails) && item.thumbnails.length > 0
          ? item.thumbnails[item.thumbnails.length - 1]?.url
          : undefined) ||
        (item.id ? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg` : undefined);

      if (videoUrl) {
        results.push({
          id: item.id,
          title: item.title || 'Untitled Clip',
          url: videoUrl,
          duration: item.duration || 0,
          uploader: item.uploader || item.channel,
          thumbnail: bestThumb,
          viewCount: typeof item.view_count === 'number' ? item.view_count : undefined,
        });
      }
    } catch {
      // skip malformed lines
    }
  }
  return results;
}

export interface DownloadClipOptions {
  url: string;
  name?: string;
  startTime?: number;
  endTime?: number;
  audioOnly?: boolean;
}

export interface DownloadSubtitlesOptions {
  url: string;
  lang?: string;
  includeAutoSubs?: boolean;
  format?: 'srt' | 'vtt' | 'text';
}

export interface DownloadSubtitlesResult {
  found: boolean;
  url: string;
  language?: string;
  format: 'srt' | 'vtt' | 'text';
  content: string;
  truncated?: boolean;
  message?: string;
}

function srtToPlainText(srt: string): string {
  const lines: string[] = [];
  let lastLine = '';
  for (const raw of srt.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\d+$/.test(line)) continue;
    if (/^\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[.,]\d{3}/.test(line)) continue;
    const cleaned = line.replace(/<[^>]+>/g, '').trim();
    if (!cleaned || cleaned === lastLine) continue;
    lines.push(cleaned);
    lastLine = cleaned;
  }
  return lines.join(' ');
}

/**
 * Download subtitles/captions for a video URL using yt-dlp without downloading the video.
 */
export async function downloadSubtitles(options: DownloadSubtitlesOptions): Promise<DownloadSubtitlesResult> {
  const safeUrl = assertHttpUrl(options.url);
  const lang = (options.lang || 'en').trim() || 'en';
  const format: 'srt' | 'vtt' | 'text' =
    options.format === 'vtt' || options.format === 'text' ? options.format : 'srt';
  const targetExt = format === 'vtt' ? 'vtt' : 'srt';
  const subLangArg =
    lang.includes(',') || lang.includes('*') || lang === 'all' ? lang : `${lang},${lang}.*`;

  const subDir = path.join(TEMP_DIR, `subs-${uuid().slice(0, 8)}`);
  fs.mkdirSync(subDir, { recursive: true });

  try {
    const args = [
      '-m', 'yt_dlp',
      '--skip-download',
      '--no-playlist',
      '--no-warnings',
      '--write-subs',
    ];
    if (options.includeAutoSubs !== false) {
      args.push('--write-auto-subs');
    }
    args.push(
      '--sub-langs', subLangArg,
      '--convert-subs', targetExt,
      '-o', path.join(subDir, '%(id)s.%(ext)s'),
      '--',
      safeUrl,
    );

    await runCommand('python', args, 60_000);

    const files = fs.readdirSync(subDir).filter((f) => f.endsWith(`.${targetExt}`));
    if (files.length === 0) {
      return {
        found: false,
        url: safeUrl,
        format,
        content: '',
        message: `No subtitles or auto-captions found for language "${lang}".`,
      };
    }

    const preferred =
      files.find((f) => f.endsWith(`.${lang}.${targetExt}`)) ??
      files[0];
    const parts = preferred.split('.');
    const detectedLang = parts.length >= 3 ? parts[parts.length - 2] : lang;

    let content = fs.readFileSync(path.join(subDir, preferred), 'utf8').trim();
    if (format === 'text') {
      content = srtToPlainText(content);
    }

    const MAX_CHARS = 32_000;
    let truncated = false;
    if (content.length > MAX_CHARS) {
      content = content.slice(0, MAX_CHARS) + '\n... [truncated]';
      truncated = true;
    }

    return {
      found: true,
      url: safeUrl,
      language: detectedLang,
      format,
      content,
      truncated,
    };
  } finally {
    fs.rmSync(subDir, { recursive: true, force: true });
  }
}

function buildYtDlpArgs(
  safeUrl: string,
  mediaId: string,
  options: Pick<DownloadClipOptions, 'startTime' | 'endTime' | 'audioOnly'> & { skipSections?: boolean },
): string[] {
  const outTemplate = path.join(DOWNLOADS_DIR, `${mediaId}.%(ext)s`);
  const args = [
    '-u', '-m', 'yt_dlp',
    '--newline', '--progress',
    '--no-playlist',
    '--no-warnings',
    '--continue',
    '-o', outTemplate,
  ];

  if (options.audioOnly) {
    args.push('-x', '--audio-format', 'mp3');
  } else {
    args.push(
      '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b',
      '--merge-output-format', 'mp4',
    );
  }

  if (!options.skipSections && options.startTime !== undefined && options.endTime !== undefined && options.endTime > options.startTime) {
    args.push('--download-sections', `*${options.startTime}-${options.endTime}`, '--force-keyframes-at-cuts');
  }

  args.push('--', safeUrl);
  return args;
}

function findDownloadedFile(mediaId: string): string {
  const files = fs
    .readdirSync(DOWNLOADS_DIR)
    .filter((f) => f.startsWith(mediaId) && !f.endsWith('.part') && !f.endsWith('.ytdl'));
  if (files.length === 0) {
    throw new Error('Download completed but output file was not found');
  }
  return path.join(DOWNLOADS_DIR, files[0]);
}

async function finalizeDownloadedMedia(
  mediaId: string,
  options: DownloadClipOptions,
): Promise<MediaItem> {
  const ext = options.audioOnly ? 'mp3' : 'mp4';
  const finalPath = findDownloadedFile(mediaId);
  const finalFilename = path.basename(finalPath);
  const stat = fs.statSync(finalPath);
  const probe = await probeMedia(finalPath).catch(() => ({
    duration: 0,
    width: 0,
    height: 0,
    hasAudio: true,
    codec: ext,
  }));

  const mediaItem: MediaItem = {
    id: mediaId,
    name: options.name || `Clip ${mediaId.slice(0, 6)}`,
    filename: finalFilename,
    url: urlForFile(finalPath),
    filePath: finalPath,
    type: options.audioOnly ? 'audio' : 'video',
    source: 'download',
    duration: probe.duration,
    width: probe.width,
    height: probe.height,
    size: stat.size,
    createdAt: new Date().toISOString(),
    meta: { sourceUrl: options.url },
  };

  return addMediaItem(mediaItem);
}

type ProgressReporter = (pct: number, message?: string) => void;

export async function downloadClip(
  options: DownloadClipOptions,
  onProgress?: ProgressReporter,
  signal?: AbortSignal,
): Promise<MediaItem> {
  const job = createDownloadJob(options);
  await runTrackedDownload(job, onProgress, signal);
  if (!job.mediaItem) throw new Error(job.error || 'Download interrupted');
  return job.mediaItem;
}

export type DownloadJobStatus = 'queued' | 'downloading' | 'processing' | 'done' | 'error' | 'paused';

export interface DownloadJob {
  id: string;
  mediaId: string;
  url: string;
  name: string;
  thumbnail?: string;
  duration?: number;
  audioOnly?: boolean;
  startTime?: number;
  endTime?: number;
  status: DownloadJobStatus;
  progress: number;
  message?: string;
  error?: string;
  mediaItem?: MediaItem;
  createdAt: string;
  updatedAt: string;
}

const downloadJobs = new Map<string, DownloadJob>();
const activeDownloadProcs = new Map<string, { proc: ChildProcess; pausedByUser: boolean }>();

export function listDownloadJobs(): DownloadJob[] {
  return Array.from(downloadJobs.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 40);
}

export function getDownloadJob(id: string): DownloadJob | undefined {
  return downloadJobs.get(id);
}

function parseSizeToBytes(raw: string): number {
  const m = raw.match(/^([\d.]+)\s*(KiB|MiB|GiB|KB|MB|GB|B)$/i);
  if (!m) return 0;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult =
    unit === 'gib' || unit === 'gb' ? 1024 ** 3
      : unit === 'mib' || unit === 'mb' ? 1024 ** 2
        : unit === 'kib' || unit === 'kb' ? 1024
          : 1;
  return Number.isFinite(val) ? val * mult : 0;
}

function formatByteRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  if (bytesPerSec >= 1024 ** 2) return `${(bytesPerSec / 1024 ** 2).toFixed(2)}MiB/s`;
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(1)}KiB/s`;
  return `${Math.round(bytesPerSec)}B/s`;
}

function killProcessTree(proc: ChildProcess) {
  if (!proc.pid) {
    proc.kill();
    return;
  }
  if (process.platform === 'win32') {
    try {
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      return;
    } catch {
      // fall back to proc.kill()
    }
  }
  proc.kill('SIGKILL');
}

async function runTrackedDownload(job: DownloadJob, onProgress?: ProgressReporter, signal?: AbortSignal) {
  const args = buildYtDlpArgs(job.url, job.mediaId, job);
  const update = (progress: number, message: string) => {
    job.progress = progress;
    job.message = message;
    job.updatedAt = new Date().toISOString();
    onProgress?.(progress, message);
  };

  job.status = 'downloading';
  job.error = undefined;
  update(job.progress, job.progress > 0 ? 'Resuming download…' : 'Fetching clip details…');

  let stderrTail = '';
  const sectionDuration =
    job.startTime !== undefined && job.endTime !== undefined && job.endTime > job.startTime
      ? job.endTime - job.startTime
      : 0;
  const targetDuration = sectionDuration > 0 ? sectionDuration : (job.duration && job.duration > 0 ? job.duration : 0);
  let detectedDuration = 0;
  let totalStreams = 1;
  let streamIndex = -1;
  let ffmpegStartAt = 0;
  let waitTimer: ReturnType<typeof setInterval> | null = null;
  let waitLabel = '';
  let waitStartedAt = 0;
  let gotRealProgress = false;
  let activeProc: ChildProcess | null = null;
  let sectionStalled = false;
  let allowSectionStallTimeout = sectionDuration > 0;

  const stopWaitTimer = () => {
    if (waitTimer) {
      clearInterval(waitTimer);
      waitTimer = null;
    }
  };

  const startWaitTimer = (label: string) => {
    waitLabel = label;
    waitStartedAt = Date.now();
    if (waitTimer) return;
    waitTimer = setInterval(() => {
      if (signal?.aborted) {
        stopWaitTimer();
        return;
      }
      const sec = Math.floor((Date.now() - waitStartedAt) / 1000);
      if (allowSectionStallTimeout && !gotRealProgress && sec >= 20 && activeProc) {
        sectionStalled = true;
        stopWaitTimer();
        killProcessTree(activeProc);
        return;
      }
      if (sec >= 2) {
        update(job.progress, `${waitLabel} (${sec}s)`);
      }
    }, 1000);
  };

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    const durMatch = trimmed.match(/^Duration:\s*(\d+):(\d+):([\d.]+)/);
    if (durMatch && !detectedDuration) {
      const parsed = Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]);
      if (Number.isFinite(parsed) && parsed > 0) detectedDuration = parsed;
      return;
    }

    const pctMatch = trimmed.match(/^\[download\]\s+(\d+(?:\.\d+)?)%\s+of\s+(.+)/i);
    if (pctMatch) {
      gotRealProgress = true;
      stopWaitTimer();
      const rawPct = Math.min(100, Math.max(0, Number(pctMatch[1])));
      const pct = totalStreams > 1
        ? (streamIndex <= 0 ? Math.round(rawPct * 0.8) : Math.min(99, 80 + Math.round(rawPct * 0.19)))
        : Math.round(rawPct);
      const detail = pctMatch[2].replace(/\s+/g, ' ').replace(/^~\s*/, '').trim();
      update(pct, `Downloading · ${detail}`);
      return;
    }

    const unknownSizeMatch = trimmed.match(/^\[download\]\s+([\d.]+\S+)\s+at\s+(.+?)(?:\s+\(([^)]+)\))?$/i);
    if (unknownSizeMatch) {
      gotRealProgress = true;
      stopWaitTimer();
      const parts = [unknownSizeMatch[1], unknownSizeMatch[2], unknownSizeMatch[3]].filter(Boolean);
      update(job.progress, `Downloading · ${parts.join(' · ')}`);
      return;
    }

    if (/\b(?:L?size|time|bitrate|speed)=/.test(trimmed)) {
      gotRealProgress = true;
      stopWaitTimer();
      if (!ffmpegStartAt) ffmpegStartAt = Date.now();
      const timeMatch = trimmed.match(/\btime=(\d+):(\d+):([\d.]+)/);
      const sizeMatch = trimmed.match(/\bL?size=\s*([^\s]+)/);
      const bitrateMatch = trimmed.match(/\bbitrate=\s*([^\s]+)/);
      const speedMatch = trimmed.match(/\bspeed=\s*([^\s]+)/);

      const effectiveDuration = targetDuration > 0 ? targetDuration : detectedDuration;
      const seconds = timeMatch
        ? Number(timeMatch[1]) * 3600 + Number(timeMatch[2]) * 60 + Number(timeMatch[3])
        : 0;
      const pct = timeMatch && effectiveDuration > 0
        ? Math.min(99, Math.max(1, Math.round((seconds / effectiveDuration) * 100)))
        : job.progress;

      const sizeStr = sizeMatch && sizeMatch[1] !== 'N/A' ? sizeMatch[1] : '';
      const elapsedSec = (Date.now() - ffmpegStartAt) / 1000;
      const sizeBytes = sizeStr ? parseSizeToBytes(sizeStr) : 0;
      const rateStr = elapsedSec >= 0.8 && sizeBytes > 0 ? formatByteRate(sizeBytes / elapsedSec) : '';
      const bitrateStr = bitrateMatch && bitrateMatch[1] !== 'N/A' ? bitrateMatch[1] : '';
      const speedStr = speedMatch && speedMatch[1] !== 'N/A' ? speedMatch[1] : '';

      const prefix = sectionDuration > 0 ? 'Cutting clip' : 'Downloading';
      const progressLabel = timeMatch
        ? (effectiveDuration > 0 ? `${Math.floor(seconds)}s / ${Math.round(effectiveDuration)}s` : `${Math.floor(seconds)}s`)
        : '';

      const parts = [prefix, progressLabel, sizeStr, rateStr || bitrateStr, speedStr].filter(Boolean);
      update(pct, parts.join(' · '));
      return;
    }

    if (/^Input #0,/i.test(trimmed)) {
      update(job.progress, 'Opening video stream…');
      startWaitTimer('Opening video stream…');
      return;
    }
    if (/^Input #1,/i.test(trimmed)) {
      update(job.progress, 'Opening audio stream…');
      startWaitTimer('Opening audio stream…');
      return;
    }
    if (/^Output #0,/i.test(trimmed)) {
      const msg = sectionDuration > 0 && job.startTime
        ? `Seeking to ${job.startTime}s…`
        : 'Buffering media stream…';
      update(job.progress, msg);
      startWaitTimer(msg);
      return;
    }

    if (/^\[download\]\s+Destination:/i.test(trimmed)) {
      ffmpegStartAt = 0;
      streamIndex += 1;
      if (streamIndex === 0) {
        update(0, 'Downloading media stream…');
        startWaitTimer('Downloading media stream…');
      } else {
        update(job.progress, 'Downloading audio stream…');
        startWaitTimer('Downloading audio stream…');
      }
      return;
    }

    if (/^\[youtube\]\s+Extracting URL/i.test(trimmed)) {
      update(0, 'Extracting video URL…');
      return;
    }
    if (/^\[youtube\].*Downloading webpage/i.test(trimmed)) {
      update(0, 'Fetching video page…');
      return;
    }
    if (/^\[youtube\].*Downloading .*API JSON/i.test(trimmed)) {
      update(0, 'Fetching stream info…');
      return;
    }
    if (/^\[youtube\].*Downloading m3u8/i.test(trimmed)) {
      update(0, 'Fetching stream manifest…');
      return;
    }
    const fmtMatch = trimmed.match(/^\[info\].*Downloading \d+ format\(s\):\s*(.+)/i);
    if (fmtMatch) {
      if (fmtMatch[1].includes('+')) totalStreams = 2;
      update(0, 'Selecting best stream format…');
      return;
    }
    const rangeMatch = trimmed.match(/^\[info\].*Downloading \d+ time ranges?:\s*(.+)/i);
    if (rangeMatch) {
      update(0, `Preparing section ${rangeMatch[1]}…`);
      return;
    }

    if (/^\[(Merger|ExtractAudio|ffmpeg|VideoRemuxer)\]/i.test(trimmed)) {
      stopWaitTimer();
      job.status = 'processing';
      update(100, job.audioOnly ? 'Extracting audio…' : 'Merging media streams…');
    }
  };

  const spawnYtDlp = async (ytDlpArgs: string[]) => {
    stderrTail = '';
    gotRealProgress = false;
    sectionStalled = false;
    const proc = spawn('python', ytDlpArgs, { windowsHide: true, signal });
    activeProc = proc;
    const entry = { proc, pausedByUser: false };
    activeDownloadProcs.set(job.id, entry);
    const consume = (line: string) => {
      if (!entry.pausedByUser && !signal?.aborted && !sectionStalled) handleLine(line);
    };
    createInterface({ input: proc.stdout }).on('line', consume);
    createInterface({ input: proc.stderr }).on('line', (line) => {
      stderrTail = (stderrTail + line + '\n').slice(-1000);
      consume(line);
    });
    const code = await new Promise<number | null>((resolve, reject) => {
      proc.once('error', reject);
      proc.once('close', resolve);
    }).finally(() => {
      stopWaitTimer();
      if (activeProc === proc) activeProc = null;
      if (activeDownloadProcs.get(job.id) === entry) activeDownloadProcs.delete(job.id);
    });
    return { code, pausedByUser: entry.pausedByUser };
  };

  try {
    signal?.throwIfAborted();
    let { code, pausedByUser } = await spawnYtDlp(args);
    if (pausedByUser) return;

    let usedFallbackTrim = false;
    if ((code !== 0 || sectionStalled) && sectionDuration > 0 && !signal?.aborted) {
      for (const f of fs.readdirSync(DOWNLOADS_DIR)) {
        if (f.startsWith(job.mediaId)) fs.rmSync(path.join(DOWNLOADS_DIR, f), { force: true });
      }
      detectedDuration = 0;
      totalStreams = 1;
      streamIndex = -1;
      ffmpegStartAt = 0;
      allowSectionStallTimeout = false;
      update(0, sectionStalled
        ? 'Section stream stalled — downloading full clip to trim…'
        : 'Section download failed — downloading full clip to trim…');
      ({ code, pausedByUser } = await spawnYtDlp(buildYtDlpArgs(job.url, job.mediaId, { ...job, skipSections: true })));
      if (pausedByUser) return;
      usedFallbackTrim = true;
    }

    if (code !== 0) throw new Error(stderrTail.trim() || `yt-dlp exited with code ${code}`);

    if (usedFallbackTrim && job.startTime !== undefined && job.endTime !== undefined) {
      job.status = 'processing';
      const downloadedPath = findDownloadedFile(job.mediaId);
      const ext = path.extname(downloadedPath) || (job.audioOnly ? '.mp3' : '.mp4');
      const trimmedPath = path.join(DOWNLOADS_DIR, `${job.mediaId}.trimmed${ext}`);
      update(0, `Trimming clip (${job.startTime}s–${job.endTime}s)…`);
      if (job.audioOnly) {
        const start = Math.max(0, job.startTime);
        await runCommand('ffmpeg', [
          '-y', '-ss', String(start), '-i', downloadedPath,
          '-t', String(job.endTime - start), '-c:a', 'libmp3lame', trimmedPath,
        ], 180_000);
      } else {
        await trimVideo(downloadedPath, trimmedPath, job.startTime, job.endTime, (pct, msg) => {
          update(pct, msg || `Trimming clip (${job.startTime}s–${job.endTime}s)…`);
        });
      }
      fs.renameSync(trimmedPath, downloadedPath);
    }

    job.status = 'processing';
    update(100, 'Saving clip to Library…');
    job.mediaItem = await finalizeDownloadedMedia(job.mediaId, job);
    job.status = 'done';
    update(100, 'Saved to Library');
  } catch (err) {
    stopWaitTimer();
    job.status = 'error';
    job.error = err instanceof Error ? err.message : String(err);
    job.message = 'Download failed — retry to resume';
    job.updatedAt = new Date().toISOString();
  }
}

type JobOptions = DownloadClipOptions & { thumbnail?: string; duration?: number };

function createDownloadJob(options: JobOptions): DownloadJob {
  const safeUrl = assertHttpUrl(options.url);
  const now = new Date().toISOString();
  const mediaId = uuid();
  const job: DownloadJob = {
    id: `dl-${uuid().slice(0, 8)}`,
    mediaId,
    url: safeUrl,
    name: options.name?.trim() || `Clip ${mediaId.slice(0, 6)}`,
    thumbnail: options.thumbnail,
    duration: options.duration,
    audioOnly: options.audioOnly,
    startTime: options.startTime,
    endTime: options.endTime,
    status: 'queued',
    progress: 0,
    message: 'Queued...',
    createdAt: now,
    updatedAt: now,
  };
  return job;
}

export function startDownloadJob(options: JobOptions): DownloadJob {
  const job = createDownloadJob(options);
  downloadJobs.set(job.id, job);
  void runTrackedDownload(job);
  return job;
}

export function retryDownloadJob(id: string): DownloadJob {
  const job = downloadJobs.get(id);
  if (!job) throw new Error('Download job not found');
  if (job.status === 'downloading' || job.status === 'processing' || job.status === 'queued') {
    return job;
  }
  if (job.status === 'done') {
    return job;
  }
  runTrackedDownload(job);
  return job;
}

export function pauseDownloadJob(id: string): DownloadJob {
  const job = downloadJobs.get(id);
  if (!job) throw new Error('Download job not found');
  const active = activeDownloadProcs.get(id);
  if (active) {
    active.pausedByUser = true;
    killProcessTree(active.proc);
    job.status = 'paused';
    job.message = `Paused at ${job.progress}% — resume anytime`;
    job.updatedAt = new Date().toISOString();
  }
  return job;
}

export function removeDownloadJob(id: string): boolean {
  const active = activeDownloadProcs.get(id);
  if (active) {
    active.pausedByUser = true;
    killProcessTree(active.proc);
    activeDownloadProcs.delete(id);
  }
  return downloadJobs.delete(id);
}
