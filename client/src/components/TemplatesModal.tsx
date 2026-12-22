import { useEffect, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Check,
  Sparkles,
  FolderOpen,
  Film,
  Loader2,
  Edit3,
} from 'lucide-react';
import { api } from '../api';
import { CopyableNotice } from './CopyButton';
import { MediaItem, StudioTemplate } from '../types';

interface TemplatesModalProps {
  open: boolean;
  onClose: () => void;
  templates: StudioTemplate[];
  media: MediaItem[];
  activeTemplateId: string | null;
  onSelectTemplate: (id: string | null) => void;
  onRefresh: () => void;
}

export function TemplatesModal({
  open,
  onClose,
  templates,
  media,
  activeTemplateId,
  onSelectTemplate,
  onRefresh,
}: TemplatesModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [defaultAspect, setDefaultAspect] = useState<StudioTemplate['defaultAspect']>('9:16');
  const [resourceMediaIds, setResourceMediaIds] = useState<string[]>([]);
  const [sampleMediaIds, setSampleMediaIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setCreating(false);
      setEditingId(null);
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const startNew = () => {
    setCreating(true);
    setEditingId(null);
    setName('');
    setDescription('');
    setPrompt('');
    setDefaultAspect('9:16');
    setResourceMediaIds([]);
    setSampleMediaIds([]);
    setError(null);
  };

  const startEdit = (tpl: StudioTemplate) => {
    setCreating(false);
    setEditingId(tpl.id);
    setName(tpl.name);
    setDescription(tpl.description);
    setPrompt(tpl.prompt);
    setDefaultAspect(tpl.defaultAspect);
    setResourceMediaIds(tpl.resourceMediaIds);
    setSampleMediaIds(tpl.sampleMediaIds);
    setError(null);
  };

  const toggleId = (list: string[], setList: (v: string[]) => void, id: string) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleSave = async () => {
    if (!name.trim() || !prompt.trim()) {
      setError('Template name and prompt are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (creating) {
        const res = await api.createTemplate({
          name: name.trim(),
          description: description.trim(),
          prompt: prompt.trim(),
          defaultAspect,
          resourceMediaIds,
          sampleMediaIds,
        });
        onSelectTemplate(res.template.id);
      } else if (editingId) {
        await api.updateTemplate(editingId, {
          name: name.trim(),
          description: description.trim(),
          prompt: prompt.trim(),
          defaultAspect,
          resourceMediaIds,
          sampleMediaIds,
        });
      }
      setCreating(false);
      setEditingId(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save template');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteTemplate(id);
    if (activeTemplateId === id) onSelectTemplate(null);
    if (editingId === id) setEditingId(null);
    onRefresh();
  };

  const isEditing = creating || Boolean(editingId);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-400" />
              Reel Templates
            </h2>
            <p className="text-xs text-zinc-400">
              Create reusable templates with prompts, attached resources, and sample clips to feed into the AI Director.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!isEditing && (
              <button
                onClick={startNew}
                className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white flex items-center gap-1.5 transition"
              >
                <Plus className="h-3.5 w-3.5" />
                New Template
              </button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div className="mb-4 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
              <CopyableNotice text={error}/>
            </div>
          )}

          {isEditing ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-zinc-400 mb-1">Template Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Dark Header Meme Reel"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Default Aspect</label>
                  <select
                    value={defaultAspect}
                    onChange={(e) => setDefaultAspect(e.target.value as StudioTemplate['defaultAspect'])}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-violet-500"
                  >
                    <option value="9:16">9:16 (Reels / Shorts)</option>
                    <option value="4:5">4:5 (IG Meme)</option>
                    <option value="1:1">1:1 (Square)</option>
                    <option value="16:9">16:9 (Widescreen)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Description (optional)</label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short summary of what this template produces..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Template Prompt / AI Instructions</label>
                <textarea
                  rows={4}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe exact steps, tools to call, pacing, style, and how to use attached resources..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-violet-500"
                />
              </div>

              {/* Resources & Samples pickers */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <MediaPicker
                  title="Template Resources (clips, audio, logos)"
                  media={media}
                  selectedIds={resourceMediaIds}
                  onToggle={(id) => toggleId(resourceMediaIds, setResourceMediaIds, id)}
                />
                <MediaPicker
                  title="Sample Outputs (reference examples)"
                  media={media}
                  selectedIds={sampleMediaIds}
                  onToggle={(id) => toggleId(sampleMediaIds, setSampleMediaIds, id)}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  onClick={() => {
                    setCreating(false);
                    setEditingId(null);
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Template
                </button>
              </div>
            </div>
          ) : templates.length === 0 ? (
            <div className="text-center py-12 text-zinc-500 text-xs">
              No templates yet. Click &ldquo;New Template&rdquo; to create one.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {templates.map((tpl) => {
                const isActive = tpl.id === activeTemplateId;
                return (
                  <div
                    key={tpl.id}
                    className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                      isActive
                        ? 'bg-violet-600/10 border-violet-500/50'
                        : 'bg-zinc-950 border-zinc-800'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-white">{tpl.name}</h3>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
                            {tpl.defaultAspect}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => startEdit(tpl)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                            title="Edit template"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(tpl.id)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800"
                            title="Delete template"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {tpl.description && (
                        <p className="text-xs text-zinc-400">{tpl.description}</p>
                      )}
                      <p className="text-[11px] text-zinc-500 line-clamp-3 bg-zinc-900/70 rounded-lg p-2 border border-zinc-800/70">
                        {tpl.prompt}
                      </p>

                      <div className="flex flex-wrap gap-2 pt-1 text-[10px] text-zinc-400">
                        <span className="flex items-center gap-1">
                          <FolderOpen className="h-3 w-3 text-violet-400" />
                          {tpl.resources?.length ?? tpl.resourceMediaIds.length} resources
                        </span>
                        <span className="flex items-center gap-1">
                          <Film className="h-3 w-3 text-emerald-400" />
                          {tpl.samples?.length ?? tpl.sampleMediaIds.length} samples
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        onSelectTemplate(isActive ? null : tpl.id);
                        if (!isActive) onClose();
                      }}
                      className={`w-full py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition ${
                        isActive
                          ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-violet-600 hover:bg-violet-500 text-white'
                      }`}
                    >
                      {isActive && <Check className="h-3.5 w-3.5" />}
                      {isActive ? 'Active in AI Director (Click to Clear)' : 'Use Template in AI Director'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MediaPicker({
  title,
  media,
  selectedIds,
  onToggle,
}: {
  title: string;
  media: MediaItem[];
  selectedIds: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-2">
      <p className="text-[11px] font-semibold text-zinc-300">{title}</p>
      {media.length === 0 ? (
        <p className="text-[11px] text-zinc-500 py-3">Upload or download media first to attach here.</p>
      ) : (
        <div className="max-h-36 overflow-y-auto space-y-1">
          {media.map((m) => {
            const checked = selectedIds.includes(m.id);
            return (
              <label
                key={m.id}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer transition ${
                  checked ? 'bg-violet-600/20 text-white' : 'text-zinc-300 hover:bg-zinc-900'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggle(m.id)}
                  className="rounded border-zinc-700 bg-zinc-900 text-violet-600"
                />
                <span className="truncate flex-1">{m.name}</span>
                <span className="text-[10px] text-zinc-500 uppercase">{m.type}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
