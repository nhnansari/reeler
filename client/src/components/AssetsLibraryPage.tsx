import { useMemo, useRef, useState } from 'react';
import {
  AtSign,
  BookmarkCheck,
  Edit3,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Loader2,
  Music,
  Play,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { api } from '../api';
import { AssetCategory, MediaItem, ReusableAsset } from '../types';
import { CopyableNotice } from './CopyButton';

const CATEGORIES: Array<{ id: AssetCategory; label: string }> = [
  { id: 'b-roll', label: 'B-Roll' },
  { id: 'reaction', label: 'Reaction' },
  { id: 'meme', label: 'Meme' },
  { id: 'sfx', label: 'SFX' },
  { id: 'music', label: 'Music' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'intro', label: 'Intro' },
  { id: 'outro', label: 'Outro' },
  { id: 'other', label: 'Other' },
];

interface AssetsLibraryPageProps {
  assets: ReusableAsset[];
  onRefreshAssets: () => void;
  onRefreshMedia: () => void;
  onOpenInStudio: (item: MediaItem) => void;
  onMentionInAi: (item: MediaItem) => void;
}

export function AssetsLibraryPage({
  assets,
  onRefreshAssets,
  onRefreshMedia,
  onOpenInStudio,
  onMentionInAi,
}: AssetsLibraryPageProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<AssetCategory | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Upload modal state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadCategory, setUploadCategory] = useState<AssetCategory>('b-roll');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadTags, setUploadTags] = useState('');
  const [uploading, setUploading] = useState(false);

  // Edit modal state
  const [editing, setEditing] = useState<ReusableAsset | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<AssetCategory>('other');
  const [editDescription, setEditDescription] = useState('');
  const [editTags, setEditTags] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    return assets.filter((asset) => {
      if (categoryFilter !== 'all' && asset.category !== categoryFilter) return false;
      if (typeFilter !== 'all' && asset.type !== typeFilter) return false;
      if (tokens.length === 0) return true;
      const haystack = [
        asset.name,
        asset.description,
        asset.category,
        ...asset.tags,
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [assets, query, categoryFilter, typeFilter]);

  const formatDur = (sec?: number) => {
    if (!sec) return '';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || uploading) return;
    setUploading(true);
    setError(null);
    try {
      await api.uploadAsset({
        file: uploadFile,
        name: uploadName.trim() || uploadFile.name,
        description: uploadDescription.trim(),
        category: uploadCategory,
        tags: uploadTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      onRefreshAssets();
      setUploadOpen(false);
      setUploadFile(null);
      setUploadName('');
      setUploadDescription('');
      setUploadTags('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload asset');
    } finally {
      setUploading(false);
    }
  };

  const handleUseAsset = async (asset: ReusableAsset, mention: boolean) => {
    setBusyId(asset.id);
    setError(null);
    try {
      const { mediaItem } = await api.useAsset(asset.id);
      onRefreshAssets();
      onRefreshMedia();
      if (mention) {
        onMentionInAi(mediaItem);
      } else {
        onOpenInStudio(mediaItem);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load asset');
    } finally {
      setBusyId(null);
    }
  };

  const openEdit = (asset: ReusableAsset) => {
    setEditing(asset);
    setEditName(asset.name);
    setEditCategory(asset.category);
    setEditDescription(asset.description);
    setEditTags(asset.tags.join(', '));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || savingEdit) return;
    setSavingEdit(true);
    setError(null);
    try {
      await api.updateAsset(editing.id, {
        name: editName.trim() || editing.name,
        category: editCategory,
        description: editDescription.trim(),
        tags: editTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      onRefreshAssets();
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update asset');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (asset: ReusableAsset) => {
    setBusyId(asset.id);
    setError(null);
    try {
      await api.deleteAsset(asset.id);
      onRefreshAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete asset');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col w-full max-w-6xl mx-auto p-4 sm:p-6 overflow-hidden">
      {/* Header & Controls */}
      <div className="space-y-4 pb-5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Layers className="h-4 w-4 text-violet-400" />
              Reusable Assets Library ({assets.length})
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Save memes, reaction clips, SFX, music, and b-roll once. The AI Director searches and reuses them automatically without re-downloading.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium flex items-center gap-1.5 transition shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Asset</span>
          </button>
        </div>

        {/* Search + Type Filter */}
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search assets by name, tag, or description..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
            aria-label="Filter by media type"
            className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-violet-500"
          >
            <option value="all">All types</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
            <option value="image">Image</option>
          </select>
        </div>

        {/* Category Pills */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
              categoryFilter === 'all'
                ? 'bg-violet-600 text-white'
                : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-100'
            }`}
          >
            All
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
                categoryFilter === cat.id
                  ? 'bg-violet-600 text-white'
                  : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
            <CopyableNotice text={error} />
          </div>
        )}
      </div>

      {/* Asset Grid */}
      <div className="flex-1 overflow-y-auto grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] content-start gap-4 pb-6">
        {filtered.length === 0 ? (
          <div className="col-span-full text-center py-14 px-4 text-zinc-500 space-y-2 border border-dashed border-zinc-800 rounded-2xl">
            <Layers className="h-8 w-8 mx-auto opacity-40" />
            <p className="text-sm font-medium text-zinc-300">
              {assets.length === 0 ? 'No reusable assets yet' : 'No matching assets'}
            </p>
            <p className="text-xs max-w-md mx-auto">
              {assets.length === 0
                ? 'Upload reusable clips/SFX here, promote items from Media Library, or ask the AI Director to save downloaded clips to your assets library.'
                : 'Try clearing your search or switching category filters.'}
            </p>
          </div>
        ) : (
          filtered.map((asset) => {
            const isBusy = busyId === asset.id;
            return (
              <div
                key={asset.id}
                className="flex flex-col p-3 rounded-xl border border-zinc-800/80 bg-zinc-900/90 hover:border-zinc-700 transition"
              >
                <div className="relative aspect-video rounded-lg bg-zinc-950 overflow-hidden flex items-center justify-center mb-3">
                  {asset.type === 'audio' ? (
                    <div className="flex flex-col items-center gap-1.5 text-amber-400">
                      <Music className="h-6 w-6" />
                      <audio src={asset.url} controls className="w-52 max-w-[90%] h-7" />
                    </div>
                  ) : asset.type === 'image' ? (
                    <img src={asset.url} loading="lazy" alt={asset.name} className="w-full h-full object-cover" />
                  ) : (
                    <>
                      <video
                        src={`${asset.url}#t=0.1`}
                        muted
                        preload="metadata"
                        playsInline
                        className="w-full h-full object-cover"
                      />
                      <Play className="absolute size-8 p-2 rounded-full bg-black/50 fill-white text-white pointer-events-none" />
                    </>
                  )}
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-medium uppercase text-violet-300 border border-white/10">
                    {asset.category}
                  </span>
                  {asset.usageCount > 0 && (
                    <span
                      className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-black/70 text-[10px] text-zinc-300 border border-white/10 flex items-center gap-1"
                      title={`Used ${asset.usageCount} time(s)`}
                    >
                      <BookmarkCheck className="h-3 w-3 text-emerald-400" />
                      {asset.usageCount}x
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-medium text-zinc-100 truncate" title={asset.name}>
                      {asset.name}
                    </h3>
                    <span className="text-[10px] text-zinc-500 uppercase shrink-0 flex items-center gap-1">
                      {asset.type === 'video' ? <Video className="h-3 w-3" /> : asset.type === 'audio' ? <Music className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />}
                    </span>
                  </div>

                  {asset.description && (
                    <p className="text-xs text-zinc-400 line-clamp-2">{asset.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                    {asset.duration ? <span>{formatDur(asset.duration)}</span> : null}
                    {asset.width && asset.height ? (
                      <span>
                        {asset.width}x{asset.height}
                      </span>
                    ) : null}
                  </div>

                  {asset.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {asset.tags.slice(0, 5).map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[10px] text-zinc-400"
                        >
                          <Tag className="h-2.5 w-2.5 text-zinc-500" />
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleUseAsset(asset, true)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/35 text-violet-200 text-xs font-medium flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                    title="Load into project and mention to AI Director"
                  >
                    {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AtSign className="h-3.5 w-3.5" />}
                    <span>Use with AI</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleUseAsset(asset, false)}
                    className="py-1.5 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1 transition disabled:opacity-50"
                    title="Load into Studio preview & Media Bin"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(asset)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition"
                    title="Edit metadata"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleDelete(asset)}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition"
                    title="Delete asset"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Upload Asset Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleUploadSubmit}
            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <FolderPlus className="h-4 w-4 text-violet-400" />
                Add Reusable Asset
              </h3>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="text-zinc-400 hover:text-white p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*,audio/*,image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setUploadFile(f);
                  if (f && !uploadName) {
                    setUploadName(f.name.replace(/\.[^.]+$/, ''));
                  }
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-4 px-3 rounded-xl border border-dashed border-zinc-700 hover:border-violet-500 bg-zinc-950 text-xs text-zinc-300 flex flex-col items-center gap-1.5 transition"
              >
                <Upload className="h-5 w-5 text-violet-400" />
                <span>{uploadFile ? uploadFile.name : 'Choose video, audio, or image file'}</span>
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Name</label>
                <input
                  type="text"
                  required
                  value={uploadName}
                  onChange={(e) => setUploadName(e.target.value)}
                  placeholder="e.g. Vine Boom SFX, Cat Vibing Meme"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Category</label>
                <select
                  value={uploadCategory}
                  onChange={(e) => setUploadCategory(e.target.value as AssetCategory)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Description (helps AI pick the right asset)</label>
                <textarea
                  rows={2}
                  value={uploadDescription}
                  onChange={(e) => setUploadDescription(e.target.value)}
                  placeholder="Short description of when to use this clip..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Tags (comma-separated)</label>
                <input
                  type="text"
                  value={uploadTags}
                  onChange={(e) => setUploadTags(e.target.value)}
                  placeholder="meme, reaction, funny, cat"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="px-3 py-2 rounded-lg text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!uploadFile || uploading}
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
              >
                {uploading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save Asset</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Asset Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Edit Asset Metadata</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-zinc-400 hover:text-white p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Category</label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value as AssetCategory)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Tags (comma-separated)</label>
                <input
                  type="text"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3 py-2 rounded-lg text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
              >
                {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save Changes</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
