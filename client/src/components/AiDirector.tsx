import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  Pencil,
  Undo2,
  Square,
  Loader2,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  Play,
  Trash2,
  Sparkles,
  LayoutTemplate,
  Paperclip,
  X,
  Upload,
  ChevronDown,
  Check,
  Search,
  Video,
  Music,
  Image as ImageIcon,
} from 'lucide-react';
import { api } from '../api';
import { ActivityBar } from './ActivityBar';
import { CopyButton } from './CopyButton';
import { MentionTextarea, mentionText, withoutMention } from './MentionTextarea';
import {
  ActiveChatRun,
  AgentEvent,
  ChatMessage,
  CustomAgent,
  MediaItem,
  ProviderId,
  StudioSettingsResponse,
  StudioTemplate,
  ToolCallTrace,
} from '../types';

const MarkdownMessage = lazy(() => import('./MarkdownMessage'));

interface AiDirectorProps {
  chatId: string;
  initialMessages: ChatMessage[];
  initialActiveRun?: ActiveChatRun | null;
  initialMention?: MediaItem;
  onMessagesChange?: (messages: ChatMessage[], draftTitle?: string) => void;
  activeProvider: ProviderId;
  activeModel: string;
  keyConfigured: boolean;
  settings: StudioSettingsResponse | null;
  onChangeProviderModel: (provider: ProviderId, model: string) => Promise<void> | void;
  templates: StudioTemplate[];
  activeTemplateId: string | null;
  onSelectTemplate: (id: string | null) => void;
  onOpenTemplates: () => void;
  agents: CustomAgent[];
  activeAgentId: string | null;
  onSelectAgent: (id: string | null) => void;
  onOpenAgents: () => void;
  media: MediaItem[];
  onOpenSettings: () => void;
  onMediaUpdated: () => void;
  onPreviewMediaId: (id: string) => void;
}

interface ChatDraft {
  input: string;
  resources: string[];
  template: string | null;
}

function readDraft(chatId: string): ChatDraft | null {
  try {
    return JSON.parse(localStorage.getItem(`reeler.draft.${chatId}`) ?? 'null');
  } catch {
    return null;
  }
}

interface ChatRecovery {
  previous: { messages: ChatMessage[]; draft?: ChatDraft };
  current: ChatDraft;
  lastMessageId: string | null;
}

function readRecovery(chatId: string, messages: ChatMessage[]): ChatRecovery | null {
  try {
    const saved = sessionStorage.getItem(`reeler.recovery.${chatId}`);
    if (!saved) return null;
    const recovery: ChatRecovery = JSON.parse(saved);
    if (recovery.lastMessageId !== (messages.at(-1)?.id ?? null)) return null;
    return recovery;
  } catch {
    return null;
  }
}

const PROVIDER_LABELS: Record<ProviderId, string> = {
  local: 'Local (Ollama)',
  gemini: 'Gemini',
  openai: 'OpenAI',
  deepseek: 'DeepSeek',
  orcarouter: 'Orca Router',
};

const PROVIDER_ORDER: ProviderId[] = ['local', 'gemini', 'openai', 'deepseek', 'orcarouter'];

interface CollectiveModelOption {
  provider: ProviderId;
  providerLabel: string;
  modelId: string;
  modelLabel: string;
  description: string;
  keyConfigured: boolean;
}

const STARTER_PROMPTS = [
  'Search for a funny cat meme clip, download it, convert it to 9:16, and add top text "ME ON MONDAY"',
  'Create a 3-scene 9:16 motivational reel about shipping code fast',
  'List my media library and turn the latest video into a 1.5x speed 9:16 short',
];

const STARTER_LABELS = ['Find a meme clip', 'Create a reel', 'Edit my latest video'];

function DirectorArt() {
  return (
    <div className="director-art" aria-hidden="true">
      <svg viewBox="0 0 900 160" preserveAspectRatio="none">
        <defs>
          <linearGradient id="silk">
            <stop stopColor="#3898ff" stopOpacity="0"/>
            <stop offset=".22" stopColor="#538cff"/>
            <stop offset=".48" stopColor="#8870ff"/>
            <stop offset=".75" stopColor="#c177ff"/>
            <stop offset="1" stopColor="#fe89d8" stopOpacity="0"/>
          </linearGradient>
        </defs>
        <g fill="none" stroke="url(#silk)" strokeWidth=".8">
          {Array.from({length: 44}, (_, i) => (
            <path key={i} opacity={.65 - i * .009}
              d={`M0 ${80+i} C145 ${155-i*3} 207 ${-43+i*4} 350 ${72+i}
              S590 ${-25+i*4} 716 ${55+i} S870 ${111-i*2} 900 ${55+i}`} />
          ))}
        </g>
      </svg>
      <Sparkles size={44} fill="currentColor" strokeWidth={1.3}/>
    </div>
  );
}

export function AiDirector({
  chatId,
  initialMessages,
  initialActiveRun,
  initialMention,
  onMessagesChange,
  activeProvider,
  activeModel,
  keyConfigured,
  settings,
  onChangeProviderModel,
  templates,
  activeTemplateId,
  onSelectTemplate,
  onOpenTemplates,
  agents,
  activeAgentId,
  onSelectAgent,
  onOpenAgents,
  media,
  onOpenSettings,
  onMediaUpdated,
  onPreviewMediaId,
}: AiDirectorProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [recovery] = useState(() => readRecovery(chatId, messages));
  const [draft] = useState(() => initialMention
    ? { input: `${mentionText(initialMention)} `, resources: [initialMention.id], template: null }
    : recovery?.current ?? readDraft(chatId));
  const [edit, setEdit] = useState<{id: string; text: string; resources: string[]} | null>(null);
  const [saving, setSaving] = useState(false);
  const [previous, setPrevious] = useState<ChatRecovery['previous'] | null>(recovery?.previous ?? null);
  const [input, setInput] = useState(draft?.input ?? '');
  const [additionalResourceIds, setAdditionalResourceIds] = useState<string[]>(draft?.resources ?? []);
  const [uploadingFiles, setUploadingFiles] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [showResourcePicker, setShowResourcePicker] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [streaming, setStreaming] = useState(Boolean(initialActiveRun));
  const [statusText, setStatusText] = useState<string | null>(initialActiveRun?.statusText ?? null);
  const [liveTraces, setLiveTraces] = useState<ToolCallTrace[]>(initialActiveRun?.traces ?? []);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);

  const handleAgentEvent = (ev: AgentEvent, onAssistantMessage?: () => void) => {
    if (ev.type === 'sync') {
      setStatusText(ev.statusText);
      setLiveTraces(ev.traces);
    } else if (ev.type === 'status') {
      setStatusText(ev.message);
    } else if (ev.type === 'tool_start') {
      setLiveTraces((prev) =>
        prev.some((t) => t.id === ev.trace.id)
          ? prev.map((t) => (t.id === ev.trace.id ? ev.trace : t))
          : [...prev, ev.trace],
      );
    } else if (ev.type === 'tool_progress') {
      setLiveTraces((prev) =>
        prev.map((t) =>
          t.id === ev.id && t.status === 'running'
            ? { ...t, progress: ev.progress, message: ev.message }
            : t,
        ),
      );
    } else if (ev.type === 'tool_result') {
      setLiveTraces((prev) =>
        prev.some((t) => t.id === ev.trace.id)
          ? prev.map((t) => (t.id === ev.trace.id ? ev.trace : t))
          : [...prev, ev.trace],
      );
      if (ev.trace.createdMediaId) {
        onMediaUpdated();
        onPreviewMediaId(ev.trace.createdMediaId);
      }
    } else if (ev.type === 'assistant_message') {
      onAssistantMessage?.();
      const assistantMsg: ChatMessage = {
        id: ev.id,
        role: 'assistant',
        content: ev.content,
        provider: ev.provider,
        model: ev.model,
        toolCalls: ev.toolCalls,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => (prev.some((m) => m.id === assistantMsg.id) ? prev : [...prev, assistantMsg]));
      setLiveTraces([]);
      setStatusText(null);
      onMediaUpdated();
    } else if (ev.type === 'error') {
      setError(ev.error);
    }
  };

  useEffect(() => {
    onSelectTemplate(draft?.template ?? null);
    if (initialMention) {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(input.length, input.length);
    }

    if (initialActiveRun) {
      const controller = new AbortController();
      abortRef.current = controller;
      let receivedAssistant = false;

      api
        .resumeChatStream(
          chatId,
          (ev) => handleAgentEvent(ev, () => { receivedAssistant = true; }),
          controller.signal,
        )
        .then(async (connected) => {
          if (controller.signal.aborted) return;
          if (!connected || !receivedAssistant) {
            const latest = await api.getChat(chatId);
            if (!controller.signal.aborted) {
              setMessages(latest.messages);
              onMediaUpdated();
            }
          }
        })
        .catch((err) => {
          if (!(err instanceof DOMException && err.name === 'AbortError')) {
            setError(err instanceof Error ? err.message : 'Failed to reconnect to AI Director');
          }
        })
        .finally(() => {
          if (abortRef.current === controller) {
            abortRef.current = null;
          }
          setStreaming(false);
          setLiveTraces((prev) => prev.filter((t) => t.status !== 'running'));
          setStatusText(null);
        });
    }

    return () => abortRef.current?.abort();
  }, [chatId]);

  useEffect(() => {
    const key = `reeler.draft.${chatId}`;
    try {
      if (input || additionalResourceIds.length || activeTemplateId) {
        localStorage.setItem(key, JSON.stringify({ input, resources: additionalResourceIds,
          template: activeTemplateId, updatedAt: new Date().toISOString() }));
      } else {
        localStorage.removeItem(key);
      }
    } catch { /* The draft remains available in memory. */ }
  }, [chatId, input, additionalResourceIds, activeTemplateId]);

  useEffect(() => {
    const key = `reeler.recovery.${chatId}`;
    try {
      if (!previous) {
        sessionStorage.removeItem(key);
        return;
      }
      const snapshot: ChatRecovery = {
        previous,
        current: { input, resources: additionalResourceIds, template: activeTemplateId },
        lastMessageId: messages.at(-1)?.id ?? null,
      };
      sessionStorage.setItem(key, JSON.stringify(snapshot));
    } catch {
      // Restore still works in memory if browser storage is unavailable.
    }
  }, [chatId, previous, messages, input, additionalResourceIds, activeTemplateId]);

  const draftTitle = !messages.length ? input.trim().slice(0, 48) ||
    (additionalResourceIds.length ? 'Attachments' : undefined) : undefined;
  const lastReported = useRef({ messages: initialMessages, draftTitle: undefined as string | undefined });
  useEffect(() => {
    if (lastReported.current.messages === messages && lastReported.current.draftTitle === draftTitle) return;
    lastReported.current = { messages, draftTitle };
    onMessagesChange?.(messages, draftTitle);
  }, [messages, draftTitle, onMessagesChange]);

  useEffect(() => {
    if (messages.length) bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveTraces.length, statusText, error]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 76), 200)}px`;
  }, [input]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (modelMenuOpen && modelMenuRef.current && !modelMenuRef.current.contains(target)) {
        setModelMenuOpen(false);
      }
      if (showResourcePicker && attachMenuRef.current && !attachMenuRef.current.contains(target)) {
        setShowResourcePicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [modelMenuOpen, showResourcePicker]);

  const collectiveModels = useMemo<CollectiveModelOption[]>(() => {
    if (!settings) return [];
    const list: CollectiveModelOption[] = [];
    for (const provider of PROVIDER_ORDER) {
      const models = settings.availableModels[provider] || [];
      const hasKey = settings.keys[provider]?.configured ?? false;
      const providerLabel = PROVIDER_LABELS[provider];
      for (const m of models) {
        list.push({
          provider,
          providerLabel,
          modelId: m.id,
          modelLabel: m.label,
          description: m.description,
          keyConfigured: hasKey,
        });
      }
    }
    return list;
  }, [settings]);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return collectiveModels;
    return collectiveModels.filter(
      (m) =>
        m.modelLabel.toLowerCase().includes(q) ||
        m.modelId.toLowerCase().includes(q) ||
        m.providerLabel.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q),
    );
  }, [collectiveModels, modelSearch]);

  const activeModelInfo = useMemo(
    () => collectiveModels.find((m) => m.provider === activeProvider && m.modelId === activeModel),
    [collectiveModels, activeProvider, activeModel],
  );
  const activeModelDisplay = activeModelInfo?.modelLabel || activeModel;

  const handleFilesUpload = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setError(null);
    setShowResourcePicker(false);

    for (const file of files) {
      setUploadingFiles((prev) => [...prev, file.name]);
      try {
        const item = await api.uploadMedia(file);
        onMediaUpdated();
        setAdditionalResourceIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
      } catch (err) {
        setError(err instanceof Error ? err.message : `Failed to upload ${file.name}`);
      } finally {
        setUploadingFiles((prev) => prev.filter((name) => name !== file.name));
      }
    }
  };

  const handleSend = async (original?: ChatMessage) => {
    const text = (original ? edit?.text : input)?.trim();
    if (!text || streaming || saving || uploadingFiles.length > 0 || (edit && !original)) return;

    if (!keyConfigured) {
      onOpenSettings();
      return;
    }

    const history = original ? messages.slice(0, messages.indexOf(original)) : messages;
    const resourceIdsToSend = original ? edit?.resources ?? [] : additionalResourceIds;
    const templateId = original ? original.templateId : activeTemplateId;
    setPrevious(original ? { messages } : previous?.draft ? { messages: previous.messages } : null);
    setEdit(null);
    if (!original) {
      setInput('');
      setAdditionalResourceIds([]);
    }
    setShowResourcePicker(false);
    setError(null);
    setStreaming(true);
    setLiveTraces([]);
    setStatusText('Connecting to AI Director...');

    const activeTemplate = templates.find((t) => t.id === templateId);

    const optimisticUser: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      templateId: activeTemplate?.id,
      templateName: activeTemplate?.name,
      additionalResourceIds: resourceIdsToSend,
      createdAt: new Date().toISOString(),
    };
    setMessages([...history, optimisticUser]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.streamChat(
        {
          message: text,
          chatId,
          messageId: optimisticUser.id,
          editId: original?.id,
          lastMessageId: messages.at(-1)?.id ?? null,
          provider: activeProvider,
          model: activeModel,
          templateId: templateId || undefined,
          agentId: activeAgentId || undefined,
          additionalResourceIds: resourceIdsToSend.length > 0 ? resourceIdsToSend : undefined,
        },
        (ev) => handleAgentEvent(ev),
        controller.signal,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusText(null);
      } else {
        setMessages(messages);
        setEdit(edit);
        if (!original) {
          setInput(text);
          setAdditionalResourceIds(resourceIdsToSend);
        }
        setPrevious(previous);
        setError(err instanceof Error ? err.message : 'Chat failed');
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setLiveTraces((prev) => prev.filter((t) => t.status !== 'running'));
      setStatusText(null);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    api.stopChat(chatId).catch(() => { /* Ignore stop errors if already finished */ });
  };

  const changeHistory = async (action: 'undo' | 'restore' | 'clear', message?: ChatMessage) => {
    if (saving || streaming || edit || uploadingFiles.length) return;
    const next = action === 'restore' ? previous?.messages :
      message ? messages.slice(0, messages.indexOf(message)) : [];
    if (!next) return;
    setSaving(true);
    try {
      await api.replaceChatHistory(chatId, next, messages.at(-1)?.id ?? null);
      if (action === 'restore') {
        if (previous?.draft) {
          setInput(previous.draft.input);
          setAdditionalResourceIds(previous.draft.resources);
          onSelectTemplate(previous.draft.template);
        }
        setPrevious(null);
      } else if (message) {
        setPrevious({ messages, draft: { input, resources: additionalResourceIds, template: activeTemplateId } });
        setInput(message.content);
        setAdditionalResourceIds(message.additionalResourceIds ?? []);
        onSelectTemplate(message.templateId ?? null);
        requestAnimationFrame(() => textareaRef.current?.focus());
      } else {
        setPrevious({ messages });
      }
      setMessages(next);
      setLiveTraces([]);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update chat history.');
    } finally {
      setSaving(false);
    }
  };

  const busy = streaming || saving || uploadingFiles.length > 0;

  return (
    <section className={`director ${messages.length ? '' : 'welcome'}`}>
        {previous && !streaming && (
          <button className="self-center flex items-center gap-2 text-xs text-violet-300 p-2 hover:text-white"
            disabled={busy || !!edit} onClick={() => changeHistory('restore')}>
            <Undo2 size={14}/> Restore previous conversation
          </button>
        )}
        {messages.length > 0 && !streaming && (
          <button
            disabled={busy || !!edit}
            onClick={() => changeHistory('clear')}
            className="self-end m-2 p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition"
            title="Clear chat history"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      {messages.length === 0 && (
        <div className="intro">
          <DirectorArt/>
          <h2>What will you create today?</h2>
          <p>Describe your idea, paste a clip link, or attach media to get started.</p>
        </div>
      )}
      {settings && !keyConfigured && <button onClick={onOpenSettings} className="text-xs text-amber-300 py-2">
        Connect {PROVIDER_LABELS[activeProvider]} in Settings to start creating →
      </button>}
      <div className={messages.length ? 'flex-1 overflow-y-auto p-4' : ''}>
        <div className="max-w-3xl mx-auto w-full space-y-3">

        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col gap-1.5 ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            {m.templateName && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-[10px] text-violet-300">
                <LayoutTemplate className="h-2.5 w-2.5" />
                {m.templateName}
              </span>
            )}
            {m.toolCalls && m.toolCalls.length > 0 && (
              <div className="w-full space-y-1">
                {m.toolCalls.map((tc) => (
                  <ToolTraceCard key={tc.id} trace={tc} onPreview={onPreviewMediaId} />
                ))}
              </div>
            )}
            {edit?.id === m.id ? (
              <div className="w-full rounded-2xl bg-zinc-900 border border-violet-500/60 p-3">
                <MentionTextarea autoFocus aria-label="Edit message" value={edit.text}
                  media={media} resources={edit.resources}
                  className="w-full text-sm min-h-24 resize-y outline-none"
                  onChange={(text, resources) => setEdit({id: m.id, text, resources})}
                  onKeyDown={e => {
                    if (e.key === 'Escape') setEdit(null);
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSend(m);
                  }}/>
                <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
                  <span className="mr-auto text-zinc-400">Resending replaces all later messages.</span>
                  <button className="px-2 py-2 text-zinc-300" onClick={() => setEdit(null)}>Cancel</button>
                  <button className="rounded-lg px-3 py-2 bg-violet-600 disabled:opacity-40"
                    disabled={busy || !edit.text.trim()} onClick={() => handleSend(m)}>Save &amp; resend</button>
                </div>
              </div>
            ) : <>
            <div
              id={`message-${m.id}`}
              className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere] ${
                m.role === 'user'
                  ? 'bg-violet-600 text-white rounded-br-sm'
                  : 'bg-zinc-950 border border-zinc-800 text-zinc-200 rounded-bl-sm'
              }`}
            >
              <Suspense fallback={<div className="whitespace-pre-wrap">{m.content}</div>}>
                <MarkdownMessage text={m.content}/>
              </Suspense>
            </div>
            <div className="message-actions">
              <CopyButton text={m.content} label={m.role === 'assistant' ? 'Copy agent message' : 'Copy message'} showLabel/>
              {m.role === 'user' && <>
                <button disabled={busy || !!edit} title="Edit message"
                  onClick={() => setEdit({id: m.id, text: m.content, resources: m.additionalResourceIds ?? []})}><Pencil/>Edit</button>
                <button disabled={busy || !!edit} title="Return this prompt to the composer and remove later messages"
                  onClick={() => changeHistory('undo', m)}><Undo2/>Undo</button>
              </>}
            </div>
            </>}
          </div>
        ))}

        {/* Live streaming tool calls */}
        {(streaming || liveTraces.length > 0) && (
          <div className="space-y-1.5">
            {liveTraces.map((tc) => (
              <ToolTraceCard key={tc.id} trace={tc} onPreview={onPreviewMediaId} />
            ))}
            {statusText && !liveTraces.some((t) => t.status === 'running') && (
              <div className="flex items-center gap-2 text-[11px] text-violet-300 px-1">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span className="min-w-0 break-words">{statusText}</span>
                <CopyButton text={statusText} label="Copy agent status"/>
              </div>
            )}
          </div>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span className="flex-1 min-w-0 break-words whitespace-pre-wrap">{error}</span>
            <CopyButton text={error} label="Copy error"/>
            <button className="p-1.5" onClick={() => setError(null)} aria-label="Dismiss error"><X className="size-4" /></button>
          </div>
        )}

        <div ref={bottomRef} />
        </div>
      </div>

      {/* Professional Composer Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="composer"
      >
        <div className="max-w-3xl mx-auto w-full">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="video/*,audio/*,image/*"
            onChange={(e) => {
              if (e.target.files) handleFilesUpload(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.length) {
                handleFilesUpload(e.dataTransfer.files);
              }
            }}
            className={`prompt-box relative rounded-2xl border transition p-3 ${
              dragOver
                ? 'bg-violet-950/30 border-violet-400'
                : 'bg-zinc-900/90 border-zinc-800 focus-within:border-violet-500/70'
            }`}
          >
            {/* Attached files / media chips */}
            {(additionalResourceIds.length > 0 || uploadingFiles.length > 0) && (
              <div className="flex flex-wrap gap-1.5 pb-2.5 mb-2 border-b border-zinc-800/70">
                {additionalResourceIds.map((id) => {
                  const item = media.find((m) => m.id === id);
                  if (!item) return null;
                  const Icon = item.type === 'audio' ? Music : item.type === 'image' ? ImageIcon : Video;
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-700/80 text-[11px] text-zinc-200"
                    >
                      <Icon className="h-3 w-3 text-violet-400 shrink-0" />
                      <span className="max-w-[140px] truncate">{item.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setInput(text => withoutMention(text, item));
                          setAdditionalResourceIds((prev) => prev.filter((x) => x !== id));
                        }}
                        className="text-zinc-500 hover:text-rose-400 transition"
                        title="Remove attachment"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
                {uploadingFiles.map((name, idx) => (
                  <span
                    key={`${name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/10 border border-violet-500/30 text-[11px] text-violet-300"
                  >
                    <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                    <span className="max-w-[140px] truncate">Uploading {name}...</span>
                  </span>
                ))}
              </div>
            )}

            {/* Multi-line Prompt Box */}
            <MentionTextarea
              textareaRef={textareaRef}
              media={media}
              resources={additionalResourceIds}
              rows={3}
              value={input}
              onChange={(text, resources) => {
                setInput(text);
                setAdditionalResourceIds(resources);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={
                activeTemplateId
                  ? 'Add instructions for this template...'
                  : 'Describe your video or type @ to mention a file…'
              }
              disabled={streaming || saving || !!edit}
              className="w-full min-h-[76px] max-h-[200px] resize-none bg-transparent text-[13px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-50"
            />

            {/* Bottom Composer Toolbar */}
            <div className="prompt-tools flex items-center justify-between gap-2">
              {/* Left Controls: File Attachment & Template */}
              <div className="flex items-center gap-1.5 min-w-0">
                {/* File Attachment Popover Trigger */}
                <div className="relative" ref={attachMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowResourcePicker((v) => !v);
                      setModelMenuOpen(false);
                    }}
                    className={`h-8 px-2.5 rounded-lg border text-xs flex items-center gap-1.5 shrink-0 transition ${
                      additionalResourceIds.length > 0 || showResourcePicker
                        ? 'bg-violet-600/20 border-violet-500/40 text-violet-300'
                        : 'bg-zinc-950/80 hover:bg-zinc-800 border-zinc-800 text-zinc-300'
                    }`}
                    title="Attach file or media resource"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Attach</span>
                    {additionalResourceIds.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-violet-500/30 text-[10px] font-semibold text-violet-200">
                        {additionalResourceIds.length}
                      </span>
                    )}
                  </button>

                  {showResourcePicker && (
                    <div className="absolute bottom-full left-0 mb-2 w-72 sm:w-80 bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl p-2 z-30 space-y-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/30 text-xs font-medium text-violet-200 transition"
                      >
                        <Upload className="h-3.5 w-3.5 text-violet-400" />
                        <span>Upload file from computer...</span>
                      </button>

                      <div className="border-t border-zinc-800 pt-1.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-1.5 mb-1">
                          From Media Library
                        </p>
                        <div className="max-h-40 overflow-y-auto space-y-0.5">
                          {media.length === 0 ? (
                            <p className="text-[11px] text-zinc-500 px-1.5 py-1">No media in library yet.</p>
                          ) : (
                            media.map((m) => {
                              const checked = additionalResourceIds.includes(m.id);
                              return (
                                <label
                                  key={m.id}
                                  className="flex items-center gap-2 px-1.5 py-1.5 rounded-lg hover:bg-zinc-800 text-[11px] text-zinc-200 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      if (checked) setInput(text => withoutMention(text, m));
                                      setAdditionalResourceIds((prev) =>
                                        prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id],
                                      );
                                    }}
                                    className="rounded border-zinc-700 bg-zinc-950 text-violet-600"
                                  />
                                  <span className="truncate flex-1">{m.name}</span>
                                  <span className="text-[10px] text-zinc-500 uppercase">{m.type}</span>
                                </label>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Template Selector */}
                <div className="template-choice flex items-center gap-1.5 h-8 border border-zinc-800 rounded-lg px-2 min-w-0">
                  <LayoutTemplate className="h-3.5 w-3.5 text-violet-400 shrink-0" />
                  <select
                    value={activeTemplateId || ''}
                    onChange={(e) => e.target.value === 'manage' ? onOpenTemplates() : onSelectTemplate(e.target.value || null)}
                    className="bg-transparent text-[11px] text-zinc-200 focus:outline-none w-full truncate cursor-pointer"
                    title="Select template"
                  >
                    <option value="" className="bg-zinc-900">Template</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id} className="bg-zinc-900">
                        {t.name}
                      </option>
                    ))}
                    <option value="manage" className="bg-zinc-900">Manage templates…</option>
                  </select>
                </div>

                {/* Agent Selector */}
                <div className="agent-choice flex items-center gap-1.5 h-8 border border-zinc-800 rounded-lg px-2 min-w-0">
                  <Bot className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                  <select
                    value={activeAgentId || ''}
                    onChange={(e) => e.target.value === 'manage' ? onOpenAgents() : onSelectAgent(e.target.value || null)}
                    className="bg-transparent text-[11px] text-zinc-200 focus:outline-none w-full truncate cursor-pointer"
                    title="Select custom agent"
                  >
                    <option value="" className="bg-zinc-900">Default Agent</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id} className="bg-zinc-900">
                        {a.name}
                      </option>
                    ))}
                    <option value="manage" className="bg-zinc-900">Manage agents…</option>
                  </select>
                </div>
              </div>

              {/* Right Controls: Collective Model Selector + Send/Stop */}
              <div className="flex items-center gap-2 ml-auto">
                {/* Collective Model Selector across all providers */}
                <div className="relative" ref={modelMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setModelMenuOpen((v) => !v);
                      setShowResourcePicker(false);
                      setModelSearch('');
                    }}
                    className="h-8 px-2.5 rounded-lg bg-zinc-950/80 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-200 flex items-center gap-1.5 max-w-[230px] sm:max-w-[280px] transition"
                    title={`Provider: ${PROVIDER_LABELS[activeProvider]} | Model: ${activeModelDisplay}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                        keyConfigured ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                    <span className="truncate text-[11px] font-medium text-zinc-100">
                      {activeModelDisplay.replace(` (${activeModel})`, '')}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                  </button>

                  {modelMenuOpen && (
                    <div className="absolute bottom-full right-0 mb-2 w-80 sm:w-96 bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl z-30 overflow-hidden flex flex-col">
                      <div className="p-2 border-b border-zinc-800 flex items-center gap-2">
                        <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                        <input
                          type="text"
                          value={modelSearch}
                          onChange={(e) => setModelSearch(e.target.value)}
                          placeholder="Search models or providers..."
                          autoFocus
                          className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                        />
                      </div>

                      <div className="max-h-72 overflow-y-auto p-1.5 space-y-1">
                        {filteredModels.length === 0 ? (
                          <p className="text-xs text-zinc-500 text-center py-4">No matching models</p>
                        ) : (
                          filteredModels.map((item) => {
                            const isSelected =
                              item.provider === activeProvider && item.modelId === activeModel;
                            return (
                              <button
                                key={`${item.provider}:${item.modelId}`}
                                type="button"
                                onClick={() => {
                                  onChangeProviderModel(item.provider, item.modelId);
                                  setModelMenuOpen(false);
                                }}
                                className={`w-full text-left px-2.5 py-2 rounded-lg flex items-start gap-2 transition ${
                                  isSelected
                                    ? 'bg-violet-600/20 border border-violet-500/40'
                                    : 'hover:bg-zinc-800/80 border border-transparent'
                                }`}
                              >
                                <span
                                  className={`mt-1.5 h-1.5 w-1.5 rounded-full shrink-0 ${
                                    item.keyConfigured ? 'bg-emerald-400' : 'bg-zinc-600'
                                  }`}
                                  title={
                                    item.keyConfigured
                                      ? `${item.providerLabel} API key configured`
                                      : `${item.providerLabel} API key not configured`
                                  }
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-zinc-100 truncate">
                                      {item.modelLabel}
                                    </span>
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/70 shrink-0">
                                      {item.providerLabel}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                                    {item.description}
                                  </p>
                                </div>
                                {isSelected && (
                                  <Check className="h-3.5 w-3.5 text-violet-400 shrink-0 mt-0.5" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {streaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    className="h-8 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center gap-1.5 text-xs font-medium transition"
                    title="Stop AI Director"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span className="hidden sm:inline">Stop</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim() || busy || !!edit}
                    className="submit-prompt"
                    title="Send message (Enter)"
                  >
                    <ArrowUp size={20} strokeWidth={2.4}/>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </form>
      {!messages.length && (
        <div className="ideas">
          <h3>Try a starter prompt</h3>
          <div>
            {STARTER_PROMPTS.map((prompt, index) => (
              <button key={prompt} title={prompt} onClick={() => {
                setInput(prompt);
                textareaRef.current?.focus();
              }}>
                <span>{STARTER_LABELS[index]}<ArrowUpRight size={16}/></span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function ElapsedTime({ startedAt }: { startedAt?: number }) {
  const [start] = useState(() => startedAt ?? Date.now());
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.floor((Date.now() - start) / 1000)));
  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000))), 1000);
    return () => clearInterval(timer);
  }, [start]);
  return <span className="text-zinc-400 tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>;
}

function ToolTraceCard({ trace, onPreview }: { trace: ToolCallTrace; onPreview: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const running = trace.status === 'running';
  const failed = trace.status === 'error';
  const label = trace.name.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
  const result = trace.result as { name?: string; count?: number; results?: unknown[]; message?: string } | undefined;
  const count = result?.count ?? result?.results?.length;
  const summary = result?.name || (count !== undefined ? `${count} result${count === 1 ? '' : 's'}` : result?.message);
  const progress = trace.message || (trace.progress ? 'Rendering…' : 'Working…');
  const details = useMemo(() => JSON.stringify(trace, null, 2), [trace]);
  return (
    <div className={`w-full rounded-xl border p-3 text-xs space-y-2 ${
      running ? 'bg-violet-500/5 border-violet-500/35' : failed ? 'bg-rose-500/5 border-rose-500/30' : 'bg-zinc-900/60 border-zinc-800'
    }`}>
      <div className="flex items-center gap-2">
        <button
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="flex flex-1 items-center gap-2 min-w-0 text-left text-zinc-200 hover:text-white"
        >
        {running ? (
          <Loader2 className="h-3.5 w-3.5 text-violet-400 animate-spin shrink-0" />
        ) : trace.status === 'done' ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
        ) : (
          <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
        )}
        <span className="font-medium truncate">{label}</span>
        <ChevronDown className={`size-3.5 shrink-0 text-zinc-400 transition ${expanded ? 'rotate-180' : ''}`} />
        </button>
        {running && <ElapsedTime startedAt={trace.startedAt} />}
        {running && !!trace.progress && <span className="font-medium tabular-nums text-violet-300">{trace.progress}%</span>}
        <CopyButton text={details} label="Copy tool execution"/>
      {trace.createdMediaId && (
        <button
          onClick={() => onPreview(trace.createdMediaId!)}
          className="px-2 py-1 rounded-md bg-violet-600/20 hover:bg-violet-600/40 text-violet-300 border border-violet-500/30 flex items-center gap-1 shrink-0 transition"
        >
          <Play className="h-2.5 w-2.5" />
          Preview
        </button>
      )}
      </div>
      {running && (
        <>
          <ActivityBar value={trace.progress} label={label} />
          <div className="flex items-center justify-between gap-2 text-zinc-300">
            <p className="min-w-0 break-words tabular-nums">{progress}</p>
            <CopyButton text={progress} label="Copy tool progress"/>
          </div>
        </>
      )}
      {failed && <div className="flex items-start justify-between gap-2 text-rose-300">
        <p role="alert" className="whitespace-pre-wrap break-words max-h-32 overflow-auto">{trace.error || 'Tool failed'}</p>
        <CopyButton text={trace.error || 'Tool failed'} label="Copy tool error"/>
      </div>}
      {!running && !failed && trace.result !== undefined && (
        <div className="flex items-center justify-between gap-2 text-zinc-400">
          <p className="truncate" title={summary}>{summary || 'Result'}</p>
          <CopyButton text={typeof trace.result === 'string' ? trace.result : JSON.stringify(trace.result, null, 2)} label="Copy tool result"/>
        </div>
      )}
      {expanded && (
        <pre className="rounded-lg bg-zinc-950 p-2 text-[11px] text-zinc-400 max-h-52 overflow-auto whitespace-pre-wrap break-all">
          {details}
        </pre>
      )}
    </div>
  );
}
