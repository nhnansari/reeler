import { useState, useEffect } from 'react';
import {
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Trash2,
  ChevronRight,
  ChevronLeft,
  Check,
  KeyRound,
  PlugZap,
  Save,
} from 'lucide-react';
import { api } from '../api';
import { CopyButton } from './CopyButton';
import { ProviderId, StudioSettingsResponse } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: StudioSettingsResponse | null;
  onSaved: () => void;
}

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

const STEPS = [
  { num: 1, label: 'Select Provider' },
  { num: 2, label: 'API Key & Test' },
  { num: 3, label: 'Save' },
] as const;

type WizardStep = 1 | 2 | 3;

export function SettingsModal({ open, onClose, settings, onSaved }: SettingsModalProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>('gemini');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [localBaseUrlInput, setLocalBaseUrlInput] = useState('http://localhost:11434/v1');
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testVerified, setTestVerified] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (open && settings) {
      setStep(1);
      setSelectedProvider(settings.activeProvider);
      setApiKeyInput('');
      setLocalBaseUrlInput(settings.localBaseUrl || 'http://localhost:11434/v1');
      setShowKey(false);
      setTestVerified(false);
      setStatusMsg(null);
    }
  }, [open, settings]);

  if (!open) return null;

  const providerInfo = PROVIDERS.find((p) => p.id === selectedProvider) || PROVIDERS[0];
  const isLocal = selectedProvider === 'local';
  const isConfigured = settings?.keys[selectedProvider]?.configured ?? false;
  const maskedKey = settings?.keys[selectedProvider]?.masked ?? '';
  const hasUsableKey = isLocal ? localBaseUrlInput.trim().length > 0 : (apiKeyInput.trim().length > 0 || isConfigured);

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
      const baseUrlArg = isLocal ? (localBaseUrlInput.trim() || undefined) : undefined;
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
      setStatusMsg({ type: 'ok', text: `${providerInfo.name} connected and saved.` });
      onSaved();
      setTimeout(onClose, 450);
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 sticky top-0 bg-zinc-900 z-10">
          <div>
            <h2 className="text-base font-semibold text-white">Connect AI Provider</h2>
            <p className="text-xs text-zinc-400">
              Select a provider, enter &amp; test your API key, and save.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-5 pt-4 pb-2 border-b border-zinc-800/70 bg-zinc-950/40">
          <div className="flex items-center justify-between gap-2">
            {STEPS.map((s, idx) => {
              const isCurrent = step === s.num;
              const isDone = step > s.num;
              const canJump = s.num < step || (s.num === 2 && step === 1) || (s.num === 3 && step === 2 && hasUsableKey);
              return (
                <div key={s.num} className="flex items-center flex-1 last:flex-none">
                  <button
                    type="button"
                    disabled={!canJump}
                    onClick={() => {
                      if (canJump) {
                        setStatusMsg(null);
                        setStep(s.num as WizardStep);
                      }
                    }}
                    className={`flex items-center gap-2 text-left transition ${
                      canJump ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <span
                      className={`h-6 w-6 rounded-full text-xs font-semibold flex items-center justify-center shrink-0 border transition ${
                        isCurrent
                          ? 'bg-violet-600 border-violet-500 text-white'
                          : isDone
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                            : 'bg-zinc-900 border-zinc-700 text-zinc-500'
                      }`}
                    >
                      {isDone ? <Check className="h-3.5 w-3.5" /> : s.num}
                    </span>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        isCurrent ? 'text-white' : isDone ? 'text-emerald-300' : 'text-zinc-500'
                      }`}
                    >
                      {s.label}
                    </span>
                  </button>
                  {idx < STEPS.length - 1 && (
                    <div
                      className={`flex-1 h-px mx-2.5 ${
                        step > s.num ? 'bg-emerald-500/40' : 'bg-zinc-800'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 flex-1">
          {statusMsg && (
            <div
              className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs border ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {statusMsg.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span className="min-w-0 flex-1 break-words">{statusMsg.text}</span>
              <CopyButton text={statusMsg.text} label="Copy settings message"/>
            </div>
          )}

          {/* Step 1: Select Provider */}
          {step === 1 && (
            <div className="space-y-2.5">
              <p className="text-xs text-zinc-400">Choose which AI provider you want to connect:</p>
              {PROVIDERS.map((p) => {
                const selected = selectedProvider === p.id;
                const configured = settings?.keys[p.id]?.configured;
                const masked = settings?.keys[p.id]?.masked;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectProvider(p.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition flex items-start justify-between gap-3 ${
                      selected
                        ? 'bg-violet-600/10 border-violet-500 ring-1 ring-violet-500/40'
                        : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white">{p.name}</span>
                        {configured ? (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Connected ({masked})
                          </span>
                        ) : (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                            Not set
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-400">{p.hint}</p>
                    </div>
                    <span
                      className={`mt-0.5 h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${
                        selected
                          ? 'border-violet-400 bg-violet-500 text-white'
                          : 'border-zinc-700 bg-zinc-900'
                      }`}
                    >
                      {selected && <Check className="h-2.5 w-2.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Step 2: Put Key & Test */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-violet-400" />
                    <span className="text-sm font-medium text-white">
                      {isLocal ? 'Local Server URL (No API Key Needed)' : `${providerInfo.name} API Key`}
                    </span>
                  </div>
                  {!isLocal && isConfigured && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        Saved ({maskedKey})
                      </span>
                      <button
                        type="button"
                        onClick={handleClearKey}
                        className="p-1 text-zinc-500 hover:text-rose-400 transition"
                        title="Remove saved key"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {isLocal ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={localBaseUrlInput}
                      onChange={(e) => {
                        setLocalBaseUrlInput(e.target.value);
                        setTestVerified(false);
                        setStatusMsg(null);
                      }}
                      placeholder="http://localhost:11434/v1"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-violet-500"
                      autoFocus
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => { setLocalBaseUrlInput('http://localhost:11434/v1'); setTestVerified(false); }}
                        className="px-2 py-1 rounded bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-[10px] text-zinc-300"
                      >
                        Ollama (:11434/v1)
                      </button>
                      <button
                        type="button"
                        onClick={() => { setLocalBaseUrlInput('http://localhost:1234/v1'); setTestVerified(false); }}
                        className="px-2 py-1 rounded bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-[10px] text-zinc-300"
                      >
                        LM Studio (:1234/v1)
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={apiKeyInput}
                      onChange={(e) => {
                        setApiKeyInput(e.target.value);
                        setTestVerified(false);
                        setStatusMsg(null);
                      }}
                      placeholder={
                        isConfigured
                          ? 'Leave blank to keep saved key, or enter a new key...'
                          : providerInfo.placeholder
                      }
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-3 pr-9 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-violet-500"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                      aria-label={showKey ? 'Hide key' : 'Show key'}
                    >
                      {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                )}

                <p className="text-[11px] text-zinc-500">{providerInfo.hint}</p>

                <div className="pt-1 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleTest}
                    disabled={testing || !hasUsableKey}
                    className="px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100 flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    {testing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5 text-violet-400" />
                    )}
                    {testing ? 'Testing...' : 'Test Connection'}
                  </button>

                  {testVerified && (
                    <span className="text-xs text-emerald-400 flex items-center gap-1 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Verified
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Save */}
          {step === 3 && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Connection Summary
                </h3>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between py-1 border-b border-zinc-800/70">
                    <span className="text-zinc-400">Provider</span>
                    <span className="font-medium text-white">{providerInfo.name}</span>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-zinc-800/70">
                    <span className="text-zinc-400">{isLocal ? 'Server URL' : 'API Key'}</span>
                    <span className="font-medium text-zinc-200">
                      {isLocal
                        ? localBaseUrlInput.trim()
                        : apiKeyInput.trim()
                          ? 'New key ready to save'
                          : isConfigured
                            ? `Using saved key (${maskedKey})`
                            : 'Not provided'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1">
                    <span className="text-zinc-400">Connection Test</span>
                    {testVerified ? (
                      <span className="text-emerald-400 font-medium flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Passed
                      </span>
                    ) : (
                      <span className="text-amber-400 font-medium">Not tested yet</span>
                    )}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-zinc-500">
                Keys are stored locally on your studio server. You can switch models anytime from the top header.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-800 flex items-center justify-between gap-2 sticky bottom-0 bg-zinc-900">
          <div>
            {step > 1 ? (
              <button
                type="button"
                onClick={() => {
                  setStatusMsg(null);
                  setStep((prev) => (prev - 1) as WizardStep);
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:bg-zinc-800 flex items-center gap-1 transition"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step === 1 && (
              <button
                type="button"
                onClick={() => {
                  setStatusMsg(null);
                  setStep(2);
                }}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1 transition"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}

            {step === 2 && (
              <button
                type="button"
                disabled={!hasUsableKey}
                onClick={() => {
                  setStatusMsg(null);
                  setStep(3);
                }}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1 transition disabled:opacity-50"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}

            {step === 3 && (
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !hasUsableKey}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5 transition disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save &amp; Connect
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
