import React, { useEffect, useState } from 'react';
import { Bot, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { CustomAgent } from '../types';

interface AgentsModalProps {
  open: boolean;
  onClose: () => void;
  agents: CustomAgent[];
  activeAgentId: string | null;
  onSelectAgent: (id: string | null) => void;
  onRefresh: () => Promise<void>;
}

export const AgentsModal: React.FC<AgentsModalProps> = ({
  open,
  onClose,
  agents,
  activeAgentId,
  onSelectAgent,
  onRefresh,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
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

  const startCreate = () => {
    setCreating(true);
    setEditingId(null);
    setName('');
    setDescription('');
    setSystemPrompt('');
    setError(null);
  };

  const startEdit = (agent: CustomAgent) => {
    setCreating(false);
    setEditingId(agent.id);
    setName(agent.name);
    setDescription(agent.description);
    setSystemPrompt(agent.systemPrompt);
    setError(null);
  };

  const cancelForm = () => {
    setCreating(false);
    setEditingId(null);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !systemPrompt.trim()) {
      setError('Name and system instructions are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (creating) {
        const { agent } = await api.createAgent({
          name: name.trim(),
          description: description.trim(),
          systemPrompt: systemPrompt.trim(),
        });
        onSelectAgent(agent.id);
      } else if (editingId) {
        await api.updateAgent(editingId, {
          name: name.trim(),
          description: description.trim(),
          systemPrompt: systemPrompt.trim(),
        });
      }
      await onRefresh();
      cancelForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save agent');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteAgent(id);
      if (activeAgentId === id) {
        onSelectAgent(null);
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete agent');
    }
  };

  const showForm = creating || editingId !== null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#262733] bg-[#0f1016] text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#262733] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Custom Agents</h2>
              <p className="text-xs text-zinc-400">
                Create agents with custom system instructions for chat
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!showForm && (
              <button
                onClick={startCreate}
                className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-500"
              >
                <Plus className="h-3.5 w-3.5" />
                New Agent
              </button>
            )}
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          {showForm ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Agent Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Script Writer, Meme Critic, YouTube Strategist"
                  className="w-full rounded-lg border border-[#262733] bg-[#161722] px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                  autoFocus
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Description <span className="text-zinc-500">(optional)</span>
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short summary of what this agent does"
                  className="w-full rounded-lg border border-[#262733] bg-[#161722] px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  System Instructions
                </label>
                <textarea
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  rows={8}
                  placeholder="You are an expert..."
                  className="w-full resize-y rounded-lg border border-[#262733] bg-[#161722] px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={cancelForm}
                  className="rounded-lg border border-[#262733] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : creating ? 'Create Agent' : 'Save Changes'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-2.5">
              {/* Default Reeler AI option */}
              <div
                onClick={() => {
                  onSelectAgent(null);
                  onClose();
                }}
                className={`flex cursor-pointer items-center justify-between rounded-xl border p-3.5 transition ${
                  activeAgentId === null
                    ? 'border-indigo-500/60 bg-indigo-500/10'
                    : 'border-[#262733] bg-[#14151e] hover:border-zinc-700'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-zinc-100">
                      Reeler AI (Default)
                    </span>
                    {activeAgentId === null && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
                        <Check className="h-3 w-3" /> Active
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Built-in AI video director and meme/shorts editor
                  </p>
                </div>
              </div>

              {agents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#262733] py-8 text-center">
                  <Bot className="mx-auto mb-2 h-6 w-6 text-zinc-500" />
                  <p className="text-xs text-zinc-400">
                    No custom agents yet. Click "New Agent" to create one.
                  </p>
                </div>
              ) : (
                agents.map((agent) => {
                  const isActive = activeAgentId === agent.id;
                  return (
                    <div
                      key={agent.id}
                      onClick={() => {
                        onSelectAgent(agent.id);
                        onClose();
                      }}
                      className={`group flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-3.5 transition ${
                        isActive
                          ? 'border-indigo-500/60 bg-indigo-500/10'
                          : 'border-[#262733] bg-[#14151e] hover:border-zinc-700'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-zinc-100">
                            {agent.name}
                          </span>
                          {isActive && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
                              <Check className="h-3 w-3" /> Active
                            </span>
                          )}
                        </div>
                        {agent.description && (
                          <p className="mt-0.5 text-xs text-zinc-400">
                            {agent.description}
                          </p>
                        )}
                        <p className="mt-1.5 line-clamp-2 font-mono text-[11px] text-zinc-500">
                          {agent.systemPrompt}
                        </p>
                      </div>
                      <div
                        className="flex shrink-0 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          onClick={() => startEdit(agent)}
                          title="Edit agent"
                          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(agent.id)}
                          title="Delete agent"
                          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
