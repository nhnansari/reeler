import { useState, useEffect } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Trash2,
  KeyRound,
  PlugZap,
  Save,
  Sparkles,
  Server,
  Sliders,
  ArrowLeft,
} from 'lucide-react';
import { api } from '../api';
import { CopyButton } from './CopyButton';
import { ProviderId, StudioSettingsResponse } from '../types';

export type SettingsSection = 'providers' | 'skills' | 'mcps' | 'general';

interface SettingsPageProps {
  settings: StudioSettingsResponse | null;
  onSaved: () => void;
  onBackToStudio: () => void;
}

const SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  description: string;
  icon: typeof KeyRound;
  badge?: string;
}> = [
  {
    id: 'providers',
    label: 'AI Providers',
    description: 'API keys, local LLM endpoints, and active model provider',
    icon: KeyRound,
  },
  {
    id: 'skills',
    label: 'Skills',
    description: 'Reusable agent skills and custom editing workflows',
    icon: Sparkles,
    badge: 'Soon',
  },
  {
    id: 'mcps',
    label: 'MCP Servers',
    description: 'Model Context Protocol tools and external integrations',
    icon: Server,
    badge: 'Soon',
  },
  {
    id: 'general',
    label: 'General',
    description: 'Studio preferences and workspace defaults',
    icon: Sliders,
  },
];

const PROVIDERS: Array<{ id: ProviderId; name: string; placeholder: string; hint: string }> = [
  {
    id: 'local',
    name: 'Local LLM (Ollama / LM Studio)',
    placeholder: 'http://localhost:11434/v1',
    hint: '100% free & offline OpenAI-compatible local server (no API key required). Supports Ollama, LM Studio, vLLM.',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    placeholder: 'AIzaSy...',
    hint: 'Used for Gemini 2.5 Flash / Pro tool-calling & optional Imagen scene generation.',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    placeholder: 'sk-proj-...',
    hint: 'Used for GPT-4o, GPT-4.1, and o3-mini models.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    placeholder: 'sk-...',
    hint: 'Used for DeepSeek V3 (deepseek-chat) & R1 via api.deepseek.com.',
  },
  {
    id: 'orcarouter',
    name: 'Orca Router',
    placeholder: 'sk-orca-...',
    hint: 'Used for OrcaRouter models (orcarouter/auto, fusion, Claude, GPT, DeepSeek) via api.orcarouter.ai/v1.',
  },
];

export function SettingsPage({ settings, onSaved, onBackToStudio }: SettingsPageProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>('providers');
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>('gemini');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [localBaseUrlInput, setLocalBaseUrlInput] = useState('http://localhost:11434/v1');
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testVerified, setTestVerified] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (settings) {
      setSelectedProvider(settings.activeProvider);
      setLocalBaseUrlInput(settings.localBaseUrl || 'http://localhost:11434/v1');
    }
  }, [settings]);

  const providerInfo = PROVIDERS.find((p) => p.id === selectedProvider) || PROVIDERS[0];
  const isLocal = selectedProvider === 'local';
  const isConfigured = settings?.keys[selectedProvider]?.configured ?? false;
  const maskedKey = settings?.keys[selectedProvider]?.masked ?? '';
  const hasUsableKey = isLocal
    ? localBaseUrlInput.trim().length > 0
    : apiKeyInput.trim().length > 0 || isConfigured;

  const handleSelectProvider = (p: ProviderId) => {
    if (p !== selectedProvider) {
      setSelectedProvider(p);
      setApiKeyInput('');
      setShowKey(false);
      setTestVerified(false);
      setStatusMsg(null);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setStatusMsg(null);
    setTestVerified(false);
    try {
      const keyArg = apiKeyInput.trim() || undefined;
      const baseUrlArg = isLocal ? localBaseUrlInput.trim() || undefined : undefined;
      const res = await api.testKey(selectedProvider, keyArg, baseUrlArg);
      setTestVerified(true);
      setStatusMsg({ type: 'ok', text: res.message || `${providerInfo.name} connection verified!` });
    } catch (err) {
      setTestVerified(false);
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Key test failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleClearKey = async () => {
    try {
      await api.updateSettings({ clearKeys: [selectedProvider] });
      setApiKeyInput('');
      setTestVerified(false);
      setStatusMsg({ type: 'ok', text: `Cleared saved ${providerInfo.name} API key.` });
      onSaved();
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to clear key' });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const trimmedKey = apiKeyInput.trim();
      await api.updateSettings({
        ...(trimmedKey ? { keys: { [selectedProvider]: trimmedKey } } : {}),
        ...(isLocal && localBaseUrlInput.trim() ? { localBaseUrl: localBaseUrlInput.trim() } : {}),
        activeProvider: selectedProvider,
      });
      setApiKeyInput('');
      setStatusMsg({ type: 'ok', text: `${providerInfo.name} connected and saved.` });
      onSaved();
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save' });
    } finally {
      setSaving(false);
    }
  };

  const currentSectionMeta = SECTIONS.find((s) => s.id === activeSection) || SECTIONS[0];

  return (
    <div className="w-full h-full flex flex-col md:flex-row overflow-hidden bg-zinc-950">
      {/* Section Navigation */}
      <aside className="shrink-0 border-b md:border-b-0 md:border-r border-white/8 md:w-64 bg-zinc-950/60 p-3 md:p-4 flex md:flex-col gap-1.5 overflow-x-auto md:overflow-y-auto">
        <div className="hidden md:flex items-center justify-between px-2 pb-3 mb-1 border-b border-white/8">
          <div>
            <h2 className="text-sm font-semibold text-white">Settings</h2>
            <p className="text-[11px] text-zinc-500">Configure studio &amp; integrations</p>
          </div>
          <button
            type="button"
            onClick={onBackToStudio}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition"
            title="Back to studio"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        </div>

        {SECTIONS.map((section) => {
          const Icon = section.icon;
          const isActive = activeSection === section.id;
          return (
            <button
              key={section.id}
              type="button"
              onClick={() => setActiveSection(section.id)}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition shrink-0 md:w-full ${
                isActive
                  ? 'bg-violet-500/15 text-violet-200 border border-violet-500/30'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/80 border border-transparent'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-violet-400' : 'text-zinc-500'}`} />
              <span className="text-xs font-medium flex-1 whitespace-nowrap">{section.label}</span>
              {section.badge && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-zinc-800 text-zinc-400 border border-zinc-700/60">
                  {section.badge}
                </span>
              )}
            </button>
          );
        })}
      </aside>

      {/* Section Content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 lg:p-8">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="border-b border-white/8 pb-4">
            <h2 className="text-lg font-semibold text-white">{currentSectionMeta.label}</h2>
            <p className="text-xs text-zinc-400 mt-0.5">{currentSectionMeta.description}</p>
          </div>

          {activeSection === 'providers' && (
            <div className="space-y-6">
              {/* Provider List */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-300">
                  Select AI Provider
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PROVIDERS.map((p) => {
                    const configured = settings?.keys[p.id]?.configured ?? false;
                    const isActive = settings?.activeProvider === p.id;
                    const isSelected = selectedProvider === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectProvider(p.id)}
                        className={`p-3 rounded-xl border text-left transition flex flex-col gap-1.5 ${
                          isSelected
                            ? 'bg-violet-500/15 border-violet-500/50 text-white'
                            : 'bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">{p.name}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isActive && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/25 text-violet-300 border border-violet-500/30">
                                Active
                              </span>
                            )}
                            {configured && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                Configured
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-relaxed">{p.hint}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Credentials & Test */}
              <div className="p-4 sm:p-5 rounded-2xl bg-zinc-900/50 border border-zinc-800 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium text-white">{providerInfo.name}</h3>
                    <p className="text-[11px] text-zinc-400">
                      {isLocal
                        ? 'Configure your local OpenAI-compatible server URL.'
                        : 'Enter an API key or test your existing saved key.'}
                    </p>
                  </div>
                  {!isLocal && isConfigured && (
                    <button
                      type="button"
                      onClick={handleClearKey}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-rose-300 hover:text-rose-200 hover:bg-rose-500/10 border border-rose-500/20 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear Key
                    </button>
                  )}
                </div>

                {isLocal ? (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-zinc-300">
                      Local Server Base URL
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={localBaseUrlInput}
                        onChange={(e) => {
                          setLocalBaseUrlInput(e.target.value);
                          setTestVerified(false);
                          setStatusMsg(null);
                        }}
                        placeholder={providerInfo.placeholder}
                        className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-violet-500"
                      />
                      <CopyButton text={localBaseUrlInput} label="Copy URL" />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {isConfigured && maskedKey && (
                      <div className="text-[11px] text-zinc-400 flex items-center gap-2">
                        <span>Saved key:</span>
                        <code className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-300">
                          {maskedKey}
                        </code>
                      </div>
                    )}
                    <label className="block text-xs font-medium text-zinc-300">
                      {isConfigured ? 'Replace API Key (optional)' : 'API Key'}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={apiKeyInput}
                        onChange={(e) => {
                          setApiKeyInput(e.target.value);
                          setTestVerified(false);
                          setStatusMsg(null);
                        }}
                        placeholder={providerInfo.placeholder}
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-3 pr-10 py-2 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-violet-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        className="absolute right-2.5 text-zinc-500 hover:text-zinc-300"
                        aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      >
                        {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {statusMsg && (
                  <div
                    className={`flex items-start gap-2 p-3 rounded-xl text-xs border ${
                      statusMsg.type === 'ok'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    {statusMsg.type === 'ok' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    )}
                    <span>{statusMsg.text}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={!hasUsableKey || testing}
                    onClick={handleTest}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-40 disabled:pointer-events-none transition"
                  >
                    {testing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5" />
                    )}
                    {testing ? 'Testing...' : testVerified ? 'Verified' : 'Test Connection'}
                  </button>
                  <button
                    type="button"
                    disabled={!hasUsableKey || saving}
                    onClick={handleSave}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-40 disabled:pointer-events-none transition"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {saving ? 'Saving...' : 'Save & Set Active'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'skills' && (
            <div className="p-6 rounded-2xl bg-zinc-900/40 border border-zinc-800/80 space-y-3">
              <div className="flex items-center gap-2.5 text-violet-300">
                <Sparkles className="h-5 w-5" />
                <h3 className="text-sm font-semibold text-white">Skills Management</h3>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                This section is reserved for managing custom AI Director skills, prompt presets, and
                reusable editing workflows.
              </p>
              <div className="text-[11px] text-zinc-500 pt-1">
                Coming soon — you will be able to install, enable, and configure skills here.
              </div>
            </div>
          )}

          {activeSection === 'mcps' && (
            <div className="p-6 rounded-2xl bg-zinc-900/40 border border-zinc-800/80 space-y-3">
              <div className="flex items-center gap-2.5 text-violet-300">
                <Server className="h-5 w-5" />
                <h3 className="text-sm font-semibold text-white">MCP Servers</h3>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                This section is reserved for connecting Model Context Protocol (MCP) servers to
                extend the AI Director with external tools, media sources, and automations.
              </p>
              <div className="text-[11px] text-zinc-500 pt-1">
                Coming soon — you will be able to add, test, and toggle MCP servers here.
              </div>
            </div>
          )}

          {activeSection === 'general' && (
            <div className="p-6 rounded-2xl bg-zinc-900/40 border border-zinc-800/80 space-y-4">
              <h3 className="text-sm font-semibold text-white">Current Configuration</h3>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80">
                  <dt className="text-zinc-500 mb-1">Active Provider</dt>
                  <dd className="text-zinc-200 font-medium">
                    {PROVIDERS.find((p) => p.id === settings?.activeProvider)?.name ||
                      settings?.activeProvider ||
                      'Not set'}
                  </dd>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80">
                  <dt className="text-zinc-500 mb-1">Active Model</dt>
                  <dd className="text-zinc-200 font-medium">
                    {settings?.activeModel || 'Default'}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
