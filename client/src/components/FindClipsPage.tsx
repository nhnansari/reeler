import { useMemo, useState } from 'react';
import {
  Search,
  Download,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Link2,
  X,
  Film,
  ExternalLink,
  ArrowLeft,
  Clock,
  FolderCheck,
  Music,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import { CopyButton, CopyableNotice } from './CopyButton';
import { DownloadJob, MediaItem, SearchClipResult } from '../types';

interface FindClipsPageProps {
  media: MediaItem[];
  downloads: DownloadJob[];
  ytDlpReady?: boolean;
  onStartDownload: (payload: {
    url: string;
    name?: string;
    audioOnly?: boolean;
    thumbnail?: string;
    duration?: number;
  }) => Promise<void>;
  onRetryDownload: (id: string) => Promise<void>;
  onPauseDownload: (id: string) => Promise<void>;
  onRemoveDownload: (id: string) => Promise<void>;
  onOpenInStudio: (item: MediaItem) => void;
  onBackToStudio: () => void;
  onOpenModels: () => void;
}

const SUGGESTED_QUERIES = [
  'cat funny meme',
  'podcast reaction clip',
  'cinematic b-roll',
  'satisfying loop',
  'green screen meme',
];

function formatDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatViews(count?: number): string {
  if (!count || !Number.isFinite(count)) return '';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M views`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K views`;
  return `${count} views`;
}

function extractYouTubeId(url: string, fallbackId?: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return v;
      const shortsMatch = parsed.pathname.match(/\/shorts\/([^/?]+)/);
      if (shortsMatch) return shortsMatch[1];
    }
    if (parsed.hostname === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      if (id) return id;
    }
  } catch {
    // ignore URL parse errors
  }
  return fallbackId || null;
}

interface PreviewTarget {
  title: string;
  url: string;
  id?: string;
  duration?: number;
  uploader?: string;
  thumbnail?: string;
  libraryItem?: MediaItem;
}

export function FindClipsPage({
  media,
  downloads,
  ytDlpReady,
  onStartDownload,
  onRetryDownload,
  onPauseDownload,
  onRemoveDownload,
  onOpenInStudio,
  onBackToStudio,
  onOpenModels,
}: FindClipsPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [results, setResults] = useState<SearchClipResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);

  const libraryBySourceUrl = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const item of media) {
      const src = item.meta?.sourceUrl;
      if (typeof src === 'string' && src) {
        map.set(src, item);
      }
    }
    return map;
  }, [media]);

  const latestJobByUrl = useMemo(() => {
    const map = new Map<string, DownloadJob>();
    for (const job of downloads) {
      if (!map.has(job.url)) {
        map.set(job.url, job);
      }
    }
    return map;
  }, [downloads]);

  const runSearch = async (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setSearchQuery(trimmed);
    setSearching(true);
    setSearchError(null);
    setHasSearched(true);
    try {
      const { results: found } = await api.searchClips(trimmed, 12);
      setResults(found);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(searchQuery);
  };

  const handleDirectUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    setSearchError(null);
    try {
      await onStartDownload({ url: trimmed });
      setUrlInput('');
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Failed to queue download');
    }
  };

  const activeDownloadCount = downloads.filter(
    (d) => d.status === 'queued' || d.status === 'downloading' || d.status === 'processing',
  ).length;

  const finishedDownloads = downloads.filter((d) => d.status === 'done');

  const clearFinished = async () => {
    await Promise.all(finishedDownloads.map((d) => onRemoveDownload(d.id)));
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col xl:flex-row bg-zinc-950 overflow-hidden">
      {/* Main Search & Results Area */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {/* Top Hero / Search Header */}
        <div className="p-4 sm:p-6 border-b border-zinc-800/90 bg-zinc-900/40 space-y-4 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                onClick={onBackToStudio}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-300 flex items-center gap-1.5 transition"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Studio</span>
              </button>
              <div>
                <h2 className="text-lg font-bold text-white tracking-tight">Find &amp; Import Clips</h2>
                <p className="text-xs text-zinc-400">
                  Search clips, preview before downloading, track progress, and save straight to your Library.
                </p>
              </div>
            </div>

            {ytDlpReady === false && (
              <div className="flex items-center gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                <span>yt-dlp is required for clip search &amp; downloads</span>
                <button
                  type="button"
                  onClick={onOpenModels}
                  className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold transition"
                >
                  Install
                </button>
              </div>
            )}
          </div>

          {/* Search & Direct URL Bars */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
            <form onSubmit={handleSearchSubmit} className="xl:col-span-7 flex gap-2">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search memes, reaction clips, gameplay, b-roll..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 transition"
                />
              </div>
              <button
                type="submit"
                disabled={searching || !searchQuery.trim()}
                className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-sm font-semibold text-white flex items-center gap-2 transition disabled:opacity-50 shrink-0"
              >
                {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                <span>Search</span>
              </button>
            </form>

            <form onSubmit={handleDirectUrlSubmit} className="xl:col-span-5 flex gap-2">
              <div className="relative flex-1">
                <Link2 className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Or paste YouTube / TikTok / MP4 URL..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-10 pr-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 transition"
                />
              </div>
              <button
                type="submit"
                disabled={!urlInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-medium text-zinc-100 flex items-center gap-1.5 transition disabled:opacity-40 shrink-0"
              >
                <Download className="h-4 w-4" />
                <span>Download</span>
              </button>
            </form>
          </div>

          {/* Quick Suggestions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-500 mr-1">Try:</span>
            {SUGGESTED_QUERIES.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => runSearch(q)}
                className="px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 hover:text-white transition"
              >
                {q}
              </button>
            ))}
          </div>

          {searchError && (
            <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3.5 py-2.5">
              <CopyableNotice text={searchError}/>
            </div>
          )}
        </div>

        {/* Results Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
          {searching ? (
            <div className="h-full flex flex-col items-center justify-center py-16 text-zinc-400 space-y-3">
              <Loader2 className="h-8 w-8 text-violet-400 animate-spin" />
              <p className="text-sm font-medium">Searching clips for &ldquo;{searchQuery}&rdquo;...</p>
            </div>
          ) : results.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center py-16 text-center text-zinc-500 space-y-3 max-w-md mx-auto">
              <div className="h-14 w-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">
                <Film className="h-7 w-7 text-violet-400/70" />
              </div>
              <p className="text-sm font-semibold text-zinc-300">
                {hasSearched ? 'No clips found for that query' : 'Discover & preview clips in full screen'}
              </p>
              <p className="text-xs text-zinc-500 leading-relaxed">
                Search for meme templates, reaction videos, gameplay, or stock b-roll. Preview any clip before
                downloading, monitor live progress, and import directly into your Library.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {results.map((clip, idx) => {
                const job = latestJobByUrl.get(clip.url);
                const libraryItem = job?.mediaItem || libraryBySourceUrl.get(clip.url);
                const isBusy =
                  job?.status === 'queued' || job?.status === 'downloading' || job?.status === 'processing';

                return (
                  <div
                    key={`${clip.url}-${idx}`}
                    className="group rounded-2xl bg-zinc-900/70 border border-zinc-800/90 hover:border-zinc-700 overflow-hidden flex flex-col transition"
                  >
                    {/* Thumbnail + Play Overlay + Length Badge */}
                    <div className="relative aspect-video bg-zinc-950 overflow-hidden">
                      {clip.thumbnail ? (
                        <img
                          src={clip.thumbnail}
                          alt={clip.title}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-zinc-700">
                          <Film className="h-10 w-10" />
                        </div>
                      )}

                      {/* Play Button Overlay */}
                      <button
                        type="button"
                        onClick={() =>
                          setPreview({
                            title: clip.title,
                            url: clip.url,
                            id: clip.id,
                            duration: clip.duration,
                            uploader: clip.uploader,
                            thumbnail: clip.thumbnail,
                            libraryItem,
                          })
                        }
                        className="absolute inset-0 bg-black/30 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 flex items-center justify-center transition-opacity"
                        title="Play preview"
                      >
                        <span className="h-12 w-12 rounded-full bg-violet-600/95 hover:bg-violet-500 text-white flex items-center justify-center shadow-lg shadow-black/50 transition-transform group-hover:scale-105">
                          <Play className="h-5 w-5 fill-current ml-0.5" />
                        </span>
                      </button>

                      {/* Duration Badge */}
                      {clip.duration > 0 && (
                        <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/80 text-white text-[11px] font-semibold tabular-nums flex items-center gap-1">
                          <Clock className="h-3 w-3 text-zinc-300" />
                          {formatDur(clip.duration)}
                        </span>
                      )}

                      {/* Library Badge */}
                      {libraryItem && (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-emerald-500/90 text-zinc-950 text-[10px] font-bold flex items-center gap-1 shadow">
                          <FolderCheck className="h-3 w-3" />
                          In Library
                        </span>
                      )}
                    </div>

                    {/* Card Body */}
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-zinc-100 line-clamp-2 leading-snug" title={clip.title}>
                          {clip.title}
                        </h3>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {clip.uploader || 'YouTube'}
                          {clip.viewCount ? ` • ${formatViews(clip.viewCount)}` : ''}
                        </p>
                      </div>

                      {/* Download Progress / Status on Card */}
                      {job && job.status !== 'done' && (
                        <div className="space-y-1.5 bg-zinc-950/90 border border-zinc-800 rounded-xl p-2.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              className={`font-medium ${
                                job.status === 'error'
                                  ? 'text-rose-400'
                                  : job.status === 'paused'
                                    ? 'text-amber-300'
                                    : 'text-violet-300'
                              }`}
                            >
                              {job.status === 'error'
                                ? 'Failed'
                                : job.status === 'paused'
                                  ? 'Paused'
                                  : job.status === 'processing'
                                    ? 'Processing...'
                                    : job.status === 'queued'
                                      ? 'Queued'
                                      : `Downloading ${job.progress}%`}
                            </span>
                            <span className="text-zinc-500 tabular-nums">{job.progress}%</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${
                                job.status === 'error'
                                  ? 'bg-rose-500'
                                  : job.status === 'paused'
                                    ? 'bg-amber-400'
                                    : 'bg-violet-500'
                              }`}
                              style={{ width: `${Math.max(4, job.progress)}%` }}
                            />
                          </div>
                          {(job.error || job.message) && (
                            <p className="text-[10px] text-zinc-400 truncate" title={job.error || job.message}>
                              {job.error || job.message}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Card Actions */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPreview({
                              title: clip.title,
                              url: clip.url,
                              id: clip.id,
                              duration: clip.duration,
                              uploader: clip.uploader,
                              thumbnail: clip.thumbnail,
                              libraryItem,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Play</span>
                        </button>

                        {isBusy && job ? (
                          <button
                            type="button"
                            onClick={() => onPauseDownload(job.id)}
                            className="flex-1 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-medium text-amber-200 flex items-center justify-center gap-1.5 transition"
                          >
                            <Pause className="h-3.5 w-3.5" />
                            <span>Pause</span>
                          </button>
                        ) : job && (job.status === 'error' || job.status === 'paused') ? (
                          <button
                            type="button"
                            onClick={() => onRetryDownload(job.id)}
                            className="flex-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{job.status === 'paused' || job.progress > 0 ? 'Resume' : 'Retry'}</span>
                          </button>
                        ) : libraryItem ? (
                          <button
                            type="button"
                            onClick={() => onOpenInStudio(libraryItem)}
                            className="flex-1 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5 transition"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Open in Studio</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onStartDownload({
                                  url: clip.url,
                                  name: clip.title.slice(0, 60),
                                  thumbnail: clip.thumbnail,
                                  duration: clip.duration,
                                })
                              }
                              className="flex-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Download</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onStartDownload({
                                  url: clip.url,
                                  name: clip.title.slice(0, 60),
                                  audioOnly: true,
                                  thumbnail: clip.thumbnail,
                                  duration: clip.duration,
                                })
                              }
                              title="Download MP3 audio only"
                              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition"
                            >
                              <Music className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Sidebar: Download Status & Queue */}
      <aside className="w-full xl:w-80 border-t xl:border-t-0 xl:border-l border-zinc-800 bg-zinc-900/40 flex flex-col max-h-[32dvh] xl:max-h-none shrink-0">
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-zinc-100">
              Downloads {downloads.length > 0 ? `(${downloads.length})` : ''}
            </h3>
            {activeDownloadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300 text-[10px] font-semibold">
                {activeDownloadCount} active
              </span>
            )}
          </div>
          {finishedDownloads.length > 0 && (
            <button
              type="button"
              onClick={clearFinished}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 transition"
            >
              Clear done
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
          {downloads.length === 0 ? (
            <div className="text-center py-10 px-4 text-zinc-500 space-y-1.5">
              <p className="text-xs font-medium text-zinc-400">No downloads yet</p>
              <p className="text-[11px]">
                Click Download on any clip or paste a URL to track progress and save it to your Library.
              </p>
            </div>
          ) : (
            downloads.map((job) => {
              const isActive =
                job.status === 'queued' || job.status === 'downloading' || job.status === 'processing';
              return (
                <div
                  key={job.id}
                  className="p-3 rounded-xl bg-zinc-950/90 border border-zinc-800 space-y-2"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="h-12 w-20 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                      {job.thumbnail ? (
                        <img src={job.thumbnail} alt={job.name} className="w-full h-full object-cover" />
                      ) : (
                        <Film className="h-4 w-4 text-zinc-600" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-1.5">
                        <p className="text-xs font-semibold text-zinc-100 truncate" title={job.name}>
                          {job.name}
                        </p>
                        <button
                          type="button"
                          onClick={() => onRemoveDownload(job.id)}
                          className="text-zinc-500 hover:text-zinc-300 p-0.5 rounded transition shrink-0"
                          title="Remove from list"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px] text-zinc-400">
                        <span
                          className={`font-semibold uppercase ${
                            job.status === 'done'
                              ? 'text-emerald-400'
                              : job.status === 'error'
                                ? 'text-rose-400'
                                : job.status === 'paused'
                                  ? 'text-amber-300'
                                  : 'text-violet-300'
                          }`}
                        >
                          {job.status === 'done' ? 'In Library' : job.status}
                        </span>
                        {job.duration ? <span>• {formatDur(job.duration)}</span> : null}
                        {job.audioOnly ? <span>• MP3</span> : null}
                      </div>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          job.status === 'done'
                            ? 'bg-emerald-500'
                            : job.status === 'error'
                              ? 'bg-rose-500'
                              : job.status === 'paused'
                                ? 'bg-amber-400'
                                : 'bg-violet-500'
                        }`}
                        style={{ width: `${job.status === 'done' ? 100 : Math.max(3, job.progress)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                      <span className="truncate" title={job.error || job.message}>
                        {job.error || job.message || `${job.progress}%`}
                      </span>
                      <CopyButton text={job.error || job.message || `${job.progress}%`} label="Copy download message"/>
                      <span className="tabular-nums shrink-0">{job.progress}%</span>
                    </div>
                  </div>

                  {/* Queue Item Actions */}
                  <div className="flex items-center gap-1.5 pt-0.5">
                    {isActive && (
                      <button
                        type="button"
                        onClick={() => onPauseDownload(job.id)}
                        className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-medium text-zinc-200 flex items-center gap-1 transition"
                      >
                        <Pause className="h-3 w-3" />
                        <span>Pause</span>
                      </button>
                    )}

                    {(job.status === 'error' || job.status === 'paused') && (
                      <button
                        type="button"
                        onClick={() => onRetryDownload(job.id)}
                        className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-[11px] font-semibold text-white flex items-center gap-1 transition"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>{job.status === 'paused' || job.progress > 0 ? 'Resume' : 'Retry'}</span>
                      </button>
                    )}

                    {job.status === 'done' && job.mediaItem && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPreview({
                              title: job.name,
                              url: job.url,
                              duration: job.duration,
                              thumbnail: job.thumbnail,
                              libraryItem: job.mediaItem,
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-medium text-zinc-200 flex items-center gap-1 transition"
                        >
                          <Play className="h-3 w-3" />
                          <span>Play</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenInStudio(job.mediaItem!)}
                          className="flex-1 px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 flex items-center justify-center gap-1 transition"
                        >
                          <FolderCheck className="h-3 w-3" />
                          <span>Open in Studio</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Clip Preview Modal */}
      {preview && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="w-full max-w-3xl rounded-2xl bg-zinc-900 border border-zinc-800 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white truncate">{preview.title}</h3>
                <p className="text-[11px] text-zinc-400">
                  {preview.uploader || 'Clip Preview'}
                  {preview.duration ? ` • ${formatDur(preview.duration)}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="aspect-video bg-black flex items-center justify-center">
              {preview.libraryItem ? (
                <video
                  src={preview.libraryItem.url}
                  controls
                  autoPlay
                  className="w-full h-full"
                />
              ) : extractYouTubeId(preview.url, preview.id) ? (
                <iframe
                  src={`https://www.youtube.com/embed/${extractYouTubeId(preview.url, preview.id)}?autoplay=1`}
                  title={preview.title}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              ) : (
                <video
                  src={preview.url}
                  controls
                  autoPlay
                  className="w-full h-full"
                />
              )}
            </div>

            <div className="px-4 py-3 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-zinc-950/60">
              <a
                href={preview.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center gap-1 transition"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open source link</span>
              </a>

              <div className="flex items-center gap-2">
                {preview.libraryItem ? (
                  <button
                    type="button"
                    onClick={() => {
                      const item = preview.libraryItem!;
                      setPreview(null);
                      onOpenInStudio(item);
                    }}
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1.5 transition"
                  >
                    <FolderCheck className="h-3.5 w-3.5" />
                    <span>Open in Studio</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onStartDownload({
                        url: preview.url,
                        name: preview.title.slice(0, 60),
                        thumbnail: preview.thumbnail,
                        duration: preview.duration,
                      });
                    }}
                    className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white flex items-center gap-1.5 transition"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download to Library</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
