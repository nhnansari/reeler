export type ProviderId = 'gemini' | 'openai' | 'deepseek' | 'orcarouter' | 'local';

export interface ProviderModelInfo {
  id: string;
  label: string;
  description: string;
}

export interface KeyStatus {
  configured: boolean;
  masked: string;
}

export interface StudioSettingsResponse {
  activeProvider: ProviderId;
  activeModel: string;
  localBaseUrl?: string;
  keys: Record<ProviderId, KeyStatus>;
  availableModels: Record<ProviderId, ProviderModelInfo[]>;
}

export type AssetCategory =
  | 'b-roll'
  | 'reaction'
  | 'sfx'
  | 'music'
  | 'overlay'
  | 'meme'
  | 'intro'
  | 'outro'
  | 'other';

export interface ReusableAsset {
  id: string;
  name: string;
  description: string;
  category: AssetCategory;
  tags: string[];
  type: 'video' | 'audio' | 'image';
  filename: string;
  url: string;
  duration?: number;
  width?: number;
  height?: number;
  size: number;
  sourceUrl?: string;
  usageCount: number;
  lastUsedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaItem {
  id: string;
  name: string;
  filename: string;
  url: string;
  type: 'video' | 'audio' | 'image';
  source: 'upload' | 'download' | 'generated' | 'edited';
  duration?: number;
  width?: number;
  height?: number;
  size: number;
  createdAt: string;
  meta?: Record<string, unknown>;
}

export interface SearchClipResult {
  id?: string;
  title: string;
  url: string;
  duration: number;
  uploader?: string;
  thumbnail?: string;
  viewCount?: number;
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

export interface ToolCallTrace {
  progress?: number;
  message?: string;
  startedAt?: number;
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  error?: string;
  status: 'running' | 'done' | 'error';
  createdMediaId?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  provider?: ProviderId;
  model?: string;
  templateId?: string;
  templateName?: string;
  agentId?: string;
  agentName?: string;
  additionalResourceIds?: string[];
  toolCalls?: ToolCallTrace[];
  createdAt: string;
}

export interface ActiveChatRun {
  statusText: string | null;
  traces: ToolCallTrace[];
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: string;
  activeRun?: ActiveChatRun | null;
}

export interface CustomAgent {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudioTemplate {
  id: string;
  name: string;
  description: string;
  prompt: string;
  resourceMediaIds: string[];
  sampleMediaIds: string[];
  resources?: MediaItem[];
  samples?: MediaItem[];
  defaultAspect: '9:16' | '4:5' | '1:1' | '16:9';
  createdAt: string;
  updatedAt: string;
}

export interface RenderJob {
  id: string;
  label: string;
  status: 'queued' | 'running' | 'done' | 'error';
  progress: number;
  message?: string;
  mediaItem?: MediaItem;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WhisperModelInfo {
  id: 'tiny' | 'base' | 'small' | 'medium';
  label: string;
  description: string;
}

export interface WhisperStatusResponse {
  installed: boolean;
  downloadedModels: string[];
  catalog: WhisperModelInfo[];
}

export interface ModelAvailabilityResponse {
  aiDirector: {
    ready: boolean;
    activeProvider: ProviderId;
    activeModel: string;
    providers: Record<ProviderId, boolean>;
    availableModels: Record<ProviderId, ProviderModelInfo[]>;
  };
  autoCaptions: {
    ready: boolean;
    local: {
      installed: boolean;
      downloadedModels: string[];
      ready: boolean;
      catalog: WhisperModelInfo[];
    };
    api: {
      openaiConfigured: boolean;
    };
  };
  voiceover: {
    ready: boolean;
    local: {
      edgeTtsInstalled: boolean;
    };
    api: {
      openaiConfigured: boolean;
    };
  };
  imageGeneration: {
    ready: boolean;
    api: {
      geminiConfigured: boolean;
    };
  };
  dependencies: {
    python: boolean;
    ffmpeg: boolean;
    ytDlp: boolean;
  };
}

export type AgentEvent =
  | { type: 'sync'; statusText: string | null; traces: ToolCallTrace[] }
  | { type: 'status'; message: string }
  | { type: 'tool_start'; trace: ToolCallTrace }
  | { type: 'tool_progress'; id: string; progress: number; message?: string }
  | { type: 'tool_result'; trace: ToolCallTrace }
  | { type: 'assistant_message'; id: string; content: string; provider: ProviderId; model: string; toolCalls: ToolCallTrace[] }
  | { type: 'error'; error: string }
  | { type: 'done' };
