import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Link2,
  Search,
  Download,
  Trash2,
  Play,
  Plus,
  Loader2,
  Video,
  Music,
  PanelLeftClose,
  AlertTriangle,
  AtSign,
  Ellipsis,
  Layers,
  X,
} from 'lucide-react';
import { api } from '../api';
import { CopyableNotice } from './CopyButton';
import { AssetCategory, DownloadJob, MediaItem } from '../types';
import { ActivityBar } from './ActivityBar';

interface MediaBinProps {
  media: MediaItem[];
  selectedId: string | null;
  stitchQueue: string[];
  onSelect: (item: MediaItem) => void;
  onMention: (item: MediaItem) => void;
  onAddToStitch: (id: string) => void;
  onRefresh: () => void;
  onAssetsRefresh?: () => void;
  onClose?: () => void;
  ytDlpReady?: boolean;
  onOpenModels?: () => void;
  onOpenFindClips?: () => void;
}

export function MediaBin({
  media,
  selectedId,
  stitchQueue,
  onSelect,
  onMention,
  onAddToStitch,
  onRefresh,
  onAssetsRefresh,
  onClose,
  ytDlpReady,
  onOpenModels,
  onOpenFindClips,
}: MediaBinProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [urlInput, setUrlInput] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [download, setDownload] = useState<DownloadJob | null>(null);
  const [menu, setMenu] = useState<{ item: MediaItem; x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [saveAssetItem, setSaveAssetItem] = useState<MediaItem | null>(null);
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState<AssetCategory>('b-roll');
  const [assetDescription, setAssetDescription] = useState('');
  const [assetTags, setAssetTags] = useState('');
  const [savingAsset, setSavingAsset] = useState(false);
  const [assetNotice, setAssetNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const outside = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', close);
    };
  }, [menu]);

  useEffect(() => {
    if (!download) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { job } = await api.getDownload(download.id);
        if (cancelled) return;
        if (job.status === 'error') throw new Error(job.error || 'Download failed');
        if (job.status === 'done' && job.mediaItem) {
          onRefresh();
          onSelect(job.mediaItem);
        } else if (job.status !== 'paused') {
          setDownload(job);
          return;
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not check download');
      }
      setDownload(null);
      setBusy(null);
    }, 800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [download]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy('Uploading...');
    setError(null);
    try {
      const item = await api.uploadMedia(file);
      onRefresh();
      onSelect(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadUrl = async (url: string, name?: string) => {
    if (!url.trim() || busy) return;
    setBusy('Downloading clip...');
    setError(null);
    try {
      const { job } = await api.startDownload({ url: url.trim(), name });
      setDownload(job);
      setUrlInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
      setBusy(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteMedia(id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const formatDur = (sec?: number) => {
    if (!sec) return '';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <aside className="flex flex-col h-full overflow-hidden p-4 sm:p-6">
      {/* Top Actions */}
      <div className="pb-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1">
            <div className="flex-1 text-sm font-semibold text-white">
              All media ({media.length})
            </div>
            {onOpenFindClips && (
              <button
                type="button"
                onClick={onOpenFindClips}
                className="py-2 px-3 text-xs font-medium rounded-lg bg-zinc-800 text-zinc-200 hover:text-white hover:bg-violet-600/20 flex items-center justify-center gap-1 transition"
                title="Open Find Clips page"
              >
                <Search className="h-3 w-3" />
                <span>Find Clips</span>
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,audio/*,image/*"
            onChange={handleUpload}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={Boolean(busy)}
            className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium flex items-center gap-1.5 transition shrink-0 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload</span>
          </button>
          {onClose && (
            <button
              onClick={onClose}
              className="hidden lg:flex p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition shrink-0"
              title="Close Media Bin"
              aria-label="Close Media Bin"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Direct URL Download */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleDownloadUrl(urlInput);
          }}
          className="flex gap-1.5"
        >
          <div className="relative flex-1">
            <Link2 className="h-3.5 w-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Paste YouTube / TikTok / MP4 URL..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-2.5 py-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
            />
          </div>
          <button
            type="submit"
            disabled={Boolean(busy) || !urlInput.trim()}
            className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition disabled:opacity-40"
            title="Download clip"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </form>

        {download ? (
          <div className="space-y-2 rounded-lg bg-violet-500/10 border border-violet-500/20 p-2.5 text-xs">
            <div className="flex items-center gap-2 text-violet-300">
              <Download className="size-3.5" />
              <span className="flex-1">{download.status === 'processing' ? 'Processing' : 'Downloading'}</span>
              {download.progress > 0 && <span className="tabular-nums">{download.progress}%</span>}
            </div>
            <ActivityBar value={download.progress} label="Download clip" />
            {download.message && <CopyableNotice text={download.message} label="Copy download message"/>}
          </div>
        ) : busy && (
          <div className="flex items-center gap-2 text-xs text-violet-300 bg-violet-500/10 border border-violet-500/20 rounded-lg px-2.5 py-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            <span>{busy}</span>
          </div>
        )}

        {error && (
          <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg px-2.5 py-1.5 break-words">
            <CopyableNotice text={error}/>
          </div>
        )}

        {assetNotice && (
          <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
            <span>{assetNotice}</span>
            <button type="button" onClick={() => setAssetNotice(null)} className="text-emerald-400 hover:text-white">
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {ytDlpReady === false && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
            <span className="flex items-center gap-1.5 min-w-0">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span className="truncate">yt-dlp missing for URL/clip downloads</span>
            </span>
            {onOpenModels && (
              <button
                type="button"
                onClick={onOpenModels}
                className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold shrink-0 transition"
              >
                Download
              </button>
            )}
          </div>
        )}
      </div>

      {/* Body */}
      <div onScroll={() => setMenu(null)} className="flex-1 overflow-y-auto grid grid-cols-[repeat(auto-fill,minmax(min(100%,255px),1fr))] content-start gap-4">
        {media.length === 0 ? (
          <div className="col-span-full text-center py-12 px-4 text-zinc-500 space-y-2">
            <Video className="h-8 w-8 mx-auto opacity-40" />
            <p className="text-xs font-medium text-zinc-400">Your Media Bin is empty</p>
            <p className="text-[11px]">
              Upload a video, paste a clip URL, search clips, or ask the AI Director to create one!
            </p>
          </div>
        ) : (
          media.map((item) => {
            const isSelected = item.id === selectedId;
            const inQueue = stitchQueue.includes(item.id);
            return (
              <div
                key={item.id}
                onContextMenu={event => {
                  event.preventDefault();
                  setMenu({ item, x: event.clientX, y: event.clientY });
                }}
                className={`group p-2.5 rounded-xl border transition ${
                  isSelected
                    ? 'bg-violet-600/15 border-violet-500/50'
                    : 'bg-zinc-900 border-zinc-800/80 hover:border-zinc-700'
                }`}
              >
                <button className="w-full text-left" onClick={() => onSelect(item)}>
                    <div className="relative aspect-video rounded-lg bg-zinc-950 overflow-hidden flex items-center justify-center mb-3">
                      {item.type === 'audio' ? (
                        <Music className="h-4 w-4 text-amber-400" />
                      ) : item.type === 'image' ? (
                        <img src={item.url} loading="lazy" alt="" className="w-full h-full object-cover"/>
                      ) : (
                        <>
                          <video src={`${item.url}#t=0.1`} muted preload="metadata" playsInline className="w-full h-full object-cover"/>
                          <Play className="absolute size-9 p-2 rounded-full bg-black/45 fill-white text-white"/>
                        </>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-100 truncate">{item.name}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] text-zinc-400">
                        <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 uppercase">
                          {item.source}
                        </span>
                        {item.duration ? <span>{formatDur(item.duration)}</span> : null}
                        {item.width && item.height ? (
                          <span>
                            {item.width}x{item.height}
                          </span>
                        ) : null}
                      </div>
                    </div>
                </button>
                  <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-end gap-2">
                    <button className="mr-auto p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800"
                      aria-label={`More actions for ${item.name}`} aria-haspopup="menu" aria-expanded={menu?.item.id === item.id}
                      onClick={event => {
                        const rect = event.currentTarget.getBoundingClientRect();
                        setMenu({ item, x: rect.left, y: rect.bottom + 4 });
                      }}>
                      <Ellipsis size={17}/>
                    </button>
                    {item.type === 'video' && (
                      <button
                        onClick={() => onAddToStitch(item.id)}
                        className={`p-1 rounded-md text-xs transition ${
                          inQueue
                            ? 'bg-violet-600 text-white'
                            : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                        }`}
                        title={inQueue ? 'In stitch queue' : 'Add to stitch queue'}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <a
                      href={`/api/media/${item.id}/download`}
                      className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition"
                      title="Export / Download"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                    <button
                      onClick={() => handleDelete(item.id)}
                      className="p-1 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition"
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
              </div>
            );
          })
        )}
      </div>
      {menu && (
        <div ref={menuRef} role="menu" aria-label={menu.item.name}
          className="fixed z-50 w-56 rounded-xl border border-zinc-700 bg-zinc-900 p-1.5 shadow-2xl"
          style={{ left: Math.max(8, Math.min(menu.x, window.innerWidth - 230)),
            top: Math.max(8, Math.min(menu.y, window.innerHeight - 110)) }}>
          <button autoFocus role="menuitem" onClick={() => onMention(menu.item)}
            className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm w-full hover:bg-violet-500/15 focus-visible:bg-violet-500/15">
            <AtSign size={16} className="text-violet-400"/> Mention to AI
          </button>
          <button role="menuitem" onClick={() => {
            const target = menu.item;
            setMenu(null);
            setSaveAssetItem(target);
            setAssetName(target.name);
            setAssetCategory(target.type === 'audio' ? 'sfx' : 'b-roll');
            setAssetDescription('');
            setAssetTags('');
          }}
            className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm w-full hover:bg-violet-500/15 focus-visible:bg-violet-500/15">
            <Layers size={16} className="text-violet-400"/> Save to Assets Library
          </button>
        </div>
      )}

      {saveAssetItem && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (savingAsset) return;
              setSavingAsset(true);
              setError(null);
              try {
                const { asset, alreadyExisted } = await api.saveMediaToAssets({
                  mediaId: saveAssetItem.id,
                  name: assetName.trim() || saveAssetItem.name,
                  description: assetDescription.trim(),
                  category: assetCategory,
                  tags: assetTags.split(',').map((t) => t.trim()).filter(Boolean),
                });
                onAssetsRefresh?.();
                setAssetNotice(
                  alreadyExisted
                    ? `"${asset.name}" is already in the Assets Library.`
                    : `Saved "${asset.name}" to Assets Library.`,
                );
                setSaveAssetItem(null);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Failed to save asset');
              } finally {
                setSavingAsset(false);
              }
            }}
            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Layers className="h-4 w-4 text-violet-400" />
                Save to Reusable Assets Library
              </h3>
              <button type="button" onClick={() => setSaveAssetItem(null)} className="text-zinc-400 hover:text-white p-1">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Asset Name</label>
                <input
                  type="text"
                  required
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Category</label>
                <select
                  value={assetCategory}
                  onChange={(e) => setAssetCategory(e.target.value as AssetCategory)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                >
                  <option value="b-roll">B-Roll</option>
                  <option value="reaction">Reaction</option>
                  <option value="meme">Meme</option>
                  <option value="sfx">SFX</option>
                  <option value="music">Music</option>
                  <option value="overlay">Overlay</option>
                  <option value="intro">Intro</option>
                  <option value="outro">Outro</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={assetDescription}
                  onChange={(e) => setAssetDescription(e.target.value)}
                  placeholder="When should the AI reuse this asset?"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Tags (comma-separated)</label>
                <input
                  type="text"
                  value={assetTags}
                  onChange={(e) => setAssetTags(e.target.value)}
                  placeholder="meme, reaction, sfx, cat"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSaveAssetItem(null)} className="px-3 py-2 rounded-lg text-xs text-zinc-300 hover:bg-zinc-800">
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAsset}
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
              >
                {savingAsset && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save Asset</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </aside>
  );
}
