import {
  AgentEvent,
  AssetCategory,
  ChatMessage,
  ChatSession,
  CustomAgent,
  DownloadJob,
  MediaItem,
  ModelAvailabilityResponse,
  ProviderId,
  RenderJob,
  ReusableAsset,
  SearchClipResult,
  StudioSettingsResponse,
  StudioTemplate,
  WhisperStatusResponse,
} from './types';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

async function readAgentStream(res: Response, onEvent: (ev: AgentEvent) => void): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr) continue;
      try {
        onEvent(JSON.parse(jsonStr) as AgentEvent);
      } catch {
        // ignore partial json
      }
    }
  }
}

export const api = {
  getSettings: () => jsonFetch<StudioSettingsResponse>('/api/settings'),

  updateSettings: (payload: {
    keys?: Partial<Record<ProviderId, string>>;
    clearKeys?: ProviderId[];
    activeProvider?: ProviderId;
    activeModel?: string;
    localBaseUrl?: string;
  }) => jsonFetch<{ ok: boolean; activeProvider: ProviderId; activeModel: string; localBaseUrl?: string; keys: StudioSettingsResponse['keys'] }>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  }),

  testKey: (provider: ProviderId, apiKey?: string, baseUrl?: string) =>
    jsonFetch<{ ok: boolean; message?: string; models?: string[]; error?: string }>('/api/settings/test', {
      method: 'POST',
      body: JSON.stringify({ provider, apiKey, baseUrl }),
    }),

  getMedia: () => jsonFetch<{ media: MediaItem[] }>('/api/media'),

  getAssets: (params?: { q?: string; category?: AssetCategory; type?: 'video' | 'audio' | 'image' }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.category) sp.set('category', params.category);
    if (params?.type) sp.set('type', params.type);
    const qs = sp.toString();
    return jsonFetch<{ assets: ReusableAsset[] }>(`/api/assets${qs ? `?${qs}` : ''}`);
  },

  uploadAsset: async (payload: {
    file: File;
    name?: string;
    description?: string;
    category?: AssetCategory;
    tags?: string[];
  }): Promise<ReusableAsset> => {
    const form = new FormData();
    form.append('file', payload.file);
    if (payload.name) form.append('name', payload.name);
    if (payload.description) form.append('description', payload.description);
    if (payload.category) form.append('category', payload.category);
    if (payload.tags?.length) form.append('tags', payload.tags.join(','));
    const res = await fetch('/api/assets/upload', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Asset upload failed');
    return data.asset as ReusableAsset;
  },

  saveMediaToAssets: (payload: {
    mediaId: string;
    name?: string;
    description?: string;
    category?: AssetCategory;
    tags?: string[];
  }) =>
    jsonFetch<{ asset: ReusableAsset; alreadyExisted: boolean }>('/api/assets/from-media', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  useAsset: (id: string, name?: string) =>
    jsonFetch<{ mediaItem: MediaItem; asset: ReusableAsset; reusedExistingMedia: boolean }>(
      `/api/assets/${id}/use`,
      {
        method: 'POST',
        body: JSON.stringify({ name }),
      },
    ),

  updateAsset: (
    id: string,
    payload: { name?: string; description?: string; category?: AssetCategory; tags?: string[] },
  ) =>
    jsonFetch<{ asset: ReusableAsset }>(`/api/assets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAsset: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/assets/${id}`, { method: 'DELETE' }),

  uploadMedia: async (file: File, name?: string): Promise<MediaItem> => {
    const form = new FormData();
    form.append('file', file);
    if (name) form.append('name', name);
    const res = await fetch('/api/media/upload', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data.item as MediaItem;
  },

  searchClips: (query: string, limit = 12) =>
    jsonFetch<{ results: SearchClipResult[] }>('/api/media/search', {
      method: 'POST',
      body: JSON.stringify({ query, limit }),
    }),

  downloadClip: (payload: { url: string; name?: string; startTime?: number; endTime?: number; audioOnly?: boolean }) =>
    jsonFetch<{ item: MediaItem }>('/api/media/download', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listDownloads: () => jsonFetch<{ downloads: DownloadJob[] }>('/api/media/downloads'),
  getDownload: (id: string) => jsonFetch<{ job: DownloadJob }>(`/api/media/downloads/${id}`),

  startDownload: (payload: {
    url: string;
    name?: string;
    startTime?: number;
    endTime?: number;
    audioOnly?: boolean;
    thumbnail?: string;
    duration?: number;
  }) =>
    jsonFetch<{ job: DownloadJob }>('/api/media/downloads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  retryDownload: (id: string) =>
    jsonFetch<{ job: DownloadJob }>(`/api/media/downloads/${id}/retry`, {
      method: 'POST',
    }),

  pauseDownload: (id: string) =>
    jsonFetch<{ job: DownloadJob }>(`/api/media/downloads/${id}/pause`, {
      method: 'POST',
    }),

  removeDownload: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/media/downloads/${id}`, {
      method: 'DELETE',
    }),

  deleteMedia: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/media/${id}`, { method: 'DELETE' }),

  studioAction: (
    action:
      | 'trim'
      | 'aspect'
      | 'caption'
      | 'meme-card'
      | 'speed'
      | 'concat'
      | 'mix-audio'
      | 'voiceover'
      | 'auto-captions'
      | 'generate'
      | 'keyframe'
      | 'pip'
      | 'color-filter'
      | 'speed-ramp'
      | 'sfx'
      | 'chroma-key',
    payload: Record<string, unknown>,
  ) =>
    jsonFetch<{ ok: boolean; item?: MediaItem; result: unknown }>(`/api/studio/${action}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  startAsyncStudioAction: (
    action:
      | 'trim'
      | 'aspect'
      | 'caption'
      | 'meme-card'
      | 'speed'
      | 'concat'
      | 'mix-audio'
      | 'voiceover'
      | 'auto-captions'
      | 'generate'
      | 'keyframe'
      | 'pip'
      | 'color-filter'
      | 'speed-ramp'
      | 'sfx'
      | 'chroma-key',
    payload: Record<string, unknown>,
  ) =>
    jsonFetch<{ ok: boolean; job: RenderJob }>(`/api/studio/async/${action}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listJobs: () => jsonFetch<{ jobs: RenderJob[] }>('/api/jobs'),

  getJob: (id: string) => jsonFetch<{ job: RenderJob }>(`/api/jobs/${id}`),

  getWhisperStatus: () => jsonFetch<WhisperStatusResponse>('/api/whisper/status'),

  downloadWhisperModel: (model: string) =>
    jsonFetch<{ ok: boolean; job: RenderJob }>('/api/whisper/download', {
      method: 'POST',
      body: JSON.stringify({ model }),
    }),

  getModelAvailability: () => jsonFetch<ModelAvailabilityResponse>('/api/models/availability'),

  installTts: () =>
    jsonFetch<{ ok: boolean; job: RenderJob }>('/api/models/install-tts', {
      method: 'POST',
    }),

  installYtdlp: () =>
    jsonFetch<{ ok: boolean; job: RenderJob }>('/api/models/install-ytdlp', {
      method: 'POST',
    }),

  listChats: () => jsonFetch<{ chats: Omit<ChatSession, 'messages'>[] }>('/api/agent/chats'),
  getChat: (id: string) => jsonFetch<ChatSession>(`/api/agent/chats/${encodeURIComponent(id)}`),
  importChats: (chats: ChatSession[]) => jsonFetch<{ ok: boolean }>('/api/agent/chats/import', {
    method: 'POST', body: JSON.stringify({ chats }),
  }),
  replaceChatHistory: (id: string, messages: ChatMessage[], lastMessageId: string | null) => jsonFetch<{ ok: boolean }>(`/api/agent/chats/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ messages, lastMessageId }),
  }),

  deleteChat: (id: string) => jsonFetch<{ ok: boolean }>(`/api/agent/chats/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getTemplates: () => jsonFetch<{ templates: StudioTemplate[] }>('/api/templates'),

  createTemplate: (payload: {
    name: string;
    description?: string;
    prompt: string;
    resourceMediaIds?: string[];
    sampleMediaIds?: string[];
    defaultAspect?: StudioTemplate['defaultAspect'];
  }) =>
    jsonFetch<{ template: StudioTemplate }>('/api/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTemplate: (
    id: string,
    payload: Partial<{
      name: string;
      description: string;
      prompt: string;
      resourceMediaIds: string[];
      sampleMediaIds: string[];
      defaultAspect: StudioTemplate['defaultAspect'];
    }>,
  ) =>
    jsonFetch<{ template: StudioTemplate }>(`/api/templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteTemplate: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/templates/${id}`, { method: 'DELETE' }),

  getAgents: () => jsonFetch<{ agents: CustomAgent[] }>('/api/agent/agents'),

  createAgent: (payload: { name: string; description?: string; systemPrompt: string }) =>
    jsonFetch<{ agent: CustomAgent }>('/api/agent/agents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAgent: (
    id: string,
    payload: Partial<{ name: string; description: string; systemPrompt: string }>,
  ) =>
    jsonFetch<{ agent: CustomAgent }>(`/api/agent/agents/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteAgent: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/agent/agents/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  streamChat: async (
    payload: {
      message: string;
      chatId: string;
      messageId: string;
      editId?: string;
      lastMessageId: string | null;
      provider?: ProviderId;
      model?: string;
      templateId?: string;
      agentId?: string;
      additionalResourceIds?: string[];
    },
    onEvent: (ev: AgentEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    const res = await fetch('/api/agent/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || 'Failed to connect to AI agent');
    }

    await readAgentStream(res, onEvent);
  },

  resumeChatStream: async (
    chatId: string,
    onEvent: (ev: AgentEvent) => void,
    signal?: AbortSignal,
  ): Promise<boolean> => {
    const res = await fetch(`/api/agent/chats/${encodeURIComponent(chatId)}/stream`, {
      method: 'GET',
      signal,
    });
    if (res.status === 204) return false;
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || 'Failed to reconnect to AI agent');
    }
    await readAgentStream(res, onEvent);
    return true;
  },

  stopChat: (chatId: string) =>
    jsonFetch<{ ok: boolean; stopped: boolean }>(`/api/agent/chats/${encodeURIComponent(chatId)}/stop`, {
      method: 'POST',
    }),
};
