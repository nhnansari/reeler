import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..', '..');
export const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..');

export const STORAGE_DIR = path.join(PROJECT_ROOT, 'storage');
export const UPLOADS_DIR = path.join(STORAGE_DIR, 'uploads');
export const DOWNLOADS_DIR = path.join(STORAGE_DIR, 'downloads');
export const EXPORTS_DIR = path.join(STORAGE_DIR, 'exports');
export const ASSETS_DIR = path.join(STORAGE_DIR, 'assets');
export const TEMP_DIR = path.join(STORAGE_DIR, 'temp');
export const WHISPER_MODELS_DIR = path.join(STORAGE_DIR, 'models', 'whisper');
export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const DATA_FILE = path.join(DATA_DIR, 'studio.json');

for (const dir of [STORAGE_DIR, UPLOADS_DIR, DOWNLOADS_DIR, EXPORTS_DIR, ASSETS_DIR, TEMP_DIR, WHISPER_MODELS_DIR, DATA_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export type ProviderId = 'gemini' | 'openai' | 'deepseek' | 'orcarouter' | 'local';

export interface ProviderModelInfo {
  id: string;
  label: string;
  description: string;
}

export const PROVIDER_MODELS: Record<ProviderId, ProviderModelInfo[]> = {
  gemini: [
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', description: 'Fast, multimodal, great for tool calling' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', description: 'Complex reasoning & creative direction' },
    { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', description: 'Low-latency general purpose' },
  ],
  openai: [
    { id: 'gpt-4o', label: 'GPT-4o', description: 'Flagship multimodal model with reliable tool use' },
    { id: 'gpt-4o-mini', label: 'GPT-4o Mini', description: 'Fast and cost-effective' },
    { id: 'gpt-4.1', label: 'GPT-4.1', description: 'Strong instruction following & coding' },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', description: 'Fast GPT-4.1 variant' },
    { id: 'o3-mini', label: 'o3-mini', description: 'Reasoning model' },
  ],
  deepseek: [
    { id: 'deepseek-chat', label: 'DeepSeek V3 (deepseek-chat)', description: 'Fast, capable, supports tool calling' },
    { id: 'deepseek-reasoner', label: 'DeepSeek R1 (deepseek-reasoner)', description: 'Deep reasoning model' },
  ],
  orcarouter: [
    { id: 'orcarouter/auto', label: 'OrcaRouter Auto', description: 'Smart router picking the optimal model per request' },
    { id: 'orcarouter/free', label: 'OrcaRouter Free', description: 'Routes across available free-tier models' },
    { id: 'orcarouter/fusion', label: 'OrcaRouter Fusion', description: 'Blends multiple frontier models for high confidence' },
    { id: 'openai/gpt-4o', label: 'OpenAI GPT-4o (via OrcaRouter)', description: 'Multimodal model with reliable tool use' },
    { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4 (via OrcaRouter)', description: 'Strong reasoning & tool calling' },
    { id: 'deepseek/deepseek-chat', label: 'DeepSeek V3 (via OrcaRouter)', description: 'Fast and cost-effective' },
  ],
  local: [
    { id: 'qwen2.5:7b', label: 'Qwen 2.5 7B (Ollama)', description: 'Strong local tool calling & scripting (no API key)' },
    { id: 'qwen2.5:14b', label: 'Qwen 2.5 14B (Ollama)', description: 'High-accuracy local reasoning & hook selection' },
    { id: 'llama3.1:8b', label: 'Llama 3.1 8B (Ollama)', description: 'Fast general-purpose local tool calling' },
    { id: 'mistral:7b', label: 'Mistral 7B (Ollama)', description: 'Lightweight local model' },
  ],
};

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
  filePath: string;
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
  filePath: string;
  type: 'video' | 'audio' | 'image';
  source: 'upload' | 'download' | 'generated' | 'edited';
  duration?: number;
  width?: number;
  height?: number;
  size: number;
  createdAt: string;
  meta?: Record<string, unknown>;
}

export interface ToolCallTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  error?: string;
  status: 'running' | 'done' | 'error';
  progress?: number;
  message?: string;
  startedAt?: number;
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
  defaultAspect: '9:16' | '4:5' | '1:1' | '16:9';
  createdAt: string;
  updatedAt: string;
}

export interface StudioSettings {
  keys: {
    gemini: string;
    openai: string;
    deepseek: string;
    orcarouter: string;
    local?: string;
  };
  localBaseUrl: string;
  activeProvider: ProviderId;
  activeModel: string;
}

export interface ChatSession {
  id: string;
  messages: ChatMessage[];
  updatedAt: string;
}

export interface StudioData {
  settings: StudioSettings;
  media: MediaItem[];
  assets: ReusableAsset[];
  templates: StudioTemplate[];
  agents: CustomAgent[];
  chats: ChatSession[];
}

const starterTemplates: StudioTemplate[] = [
  {
    id: 'tpl-ig-topbar-meme',
    name: 'IG Top-Bar Meme (Dark B&W)',
    description: 'Classic Instagram dark-header meme reel with black & white reaction clip and optional music.',
    prompt:
      'Create an Instagram-style 4:5 top-bar meme using create_top_bar_meme with theme="dark", aspect="4:5", and grayscale=true. If the user does not provide a reaction clip, search_clips and download_clip a fitting 4-8s reaction clip first. If an audio track is provided in resources or requested, mix it with mix_audio (replaceAudio=true).',
    resourceMediaIds: [],
    sampleMediaIds: [],
    defaultAspect: '4:5',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'tpl-3scene-short',
    name: '3-Scene Viral Short (9:16)',
    description: 'Fast-paced 3-scene vertical 9:16 short generated from a topic or script.',
    prompt:
      'Create a punchy 3-scene 9:16 vertical short using create_video_from_prompt. Scene 1: bold hook (2.5s), Scene 2: twist or value (3s), Scene 3: payoff/CTA (2.5s). Keep each caption under 10 words.',
    resourceMediaIds: [],
    sampleMediaIds: [],
    defaultAspect: '9:16',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const defaultData: StudioData = {
  settings: {
    keys: {
      gemini: process.env.GEMINI_API_KEY || '',
      openai: process.env.OPENAI_API_KEY || '',
      deepseek: process.env.DEEPSEEK_API_KEY || '',
      orcarouter: process.env.ORCAROUTER_API_KEY || '',
      local: 'local',
    },
    localBaseUrl: process.env.LOCAL_LLM_BASE_URL || 'http://localhost:11434/v1',
    activeProvider: 'gemini',
    activeModel: 'gemini-2.5-flash',
  },
  media: [],
  assets: [],
  templates: starterTemplates,
  agents: [],
  chats: [],
};

function loadData(): StudioData {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StudioData> & { chatHistory?: ChatMessage[] };
      const legacy = parsed.chatHistory;
      return {
        settings: {
          keys: {
            gemini: parsed.settings?.keys?.gemini ?? defaultData.settings.keys.gemini,
            openai: parsed.settings?.keys?.openai ?? defaultData.settings.keys.openai,
            deepseek: parsed.settings?.keys?.deepseek ?? defaultData.settings.keys.deepseek,
            orcarouter: parsed.settings?.keys?.orcarouter ?? defaultData.settings.keys.orcarouter,
            local: parsed.settings?.keys?.local ?? 'local',
          },
          localBaseUrl: parsed.settings?.localBaseUrl ?? defaultData.settings.localBaseUrl,
          activeProvider: parsed.settings?.activeProvider ?? 'gemini',
          activeModel: parsed.settings?.activeModel ?? 'gemini-2.5-flash',
        },
        media: Array.isArray(parsed.media) ? parsed.media : [],
        assets: Array.isArray(parsed.assets) ? parsed.assets : [],
        templates: Array.isArray(parsed.templates) ? parsed.templates : structuredClone(starterTemplates),
        agents: Array.isArray(parsed.agents) ? parsed.agents : [],
        chats: Array.isArray(parsed.chats) ? parsed.chats :
          Array.isArray(legacy) && legacy.length
            ? [{ id: 'legacy', messages: legacy, updatedAt: legacy[legacy.length - 1].createdAt }]
            : [],
      };
    }
  } catch (err) {
    console.error('Failed to load studio.json, using defaults:', err);
  }
  return structuredClone(defaultData);
}

let store: StudioData = loadData();

export function saveStore(): void {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf-8');
}

export function getStore(): StudioData {
  return store;
}

export function getChat(id: string) {
  return store.chats.find(chat => chat.id === id);
}

export function saveChat(id: string, messages: ChatMessage[]): void {
  const chat = { id, messages, updatedAt: new Date().toISOString() };
  store.chats = [chat, ...store.chats.filter(item => item.id !== id)];
  saveStore();
}

export function getApiKey(provider: ProviderId): string {
  return store.settings.keys[provider] || '';
}

export function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function addMediaItem(item: MediaItem): MediaItem {
  store.media.unshift(item);
  saveStore();
  return item;
}

export function getMediaById(id: string): MediaItem | undefined {
  return store.media.find((m) => m.id === id);
}

export function removeMediaItem(id: string): boolean {
  const idx = store.media.findIndex((m) => m.id === id);
  if (idx === -1) return false;
  const [removed] = store.media.splice(idx, 1);
  try {
    const resolvedFile = removed.filePath ? path.resolve(removed.filePath) : '';
    const resolvedAssetsDir = path.resolve(ASSETS_DIR);
    const isSharedAssetFile =
      Boolean(removed.meta?.assetId) ||
      (resolvedFile !== '' && resolvedFile.startsWith(resolvedAssetsDir + path.sep));
    if (!isSharedAssetFile && resolvedFile && fs.existsSync(resolvedFile)) {
      fs.unlinkSync(resolvedFile);
    }
  } catch {
    // ignore file unlink error
  }
  saveStore();
  return true;
}

export function urlForFile(filePath: string): string {
  const rel = path.relative(STORAGE_DIR, filePath).split(path.sep).join('/');
  return `/storage/${rel}`;
}

export function getTemplateById(id: string): StudioTemplate | undefined {
  return store.templates.find((t) => t.id === id);
}

export function getAgentById(id: string): CustomAgent | undefined {
  return store.agents.find((a) => a.id === id);
}

export function getAssets(): ReusableAsset[] {
  return store.assets;
}

export function getAssetById(id: string): ReusableAsset | undefined {
  return store.assets.find((a) => a.id === id);
}

export function addAssetItem(asset: ReusableAsset): ReusableAsset {
  store.assets.unshift(asset);
  saveStore();
  return asset;
}

export function updateAssetItem(
  id: string,
  patch: Partial<Pick<ReusableAsset, 'name' | 'description' | 'category' | 'tags' | 'usageCount' | 'lastUsedAt'>>,
): ReusableAsset | undefined {
  const asset = getAssetById(id);
  if (!asset) return undefined;
  if (patch.name !== undefined) asset.name = patch.name;
  if (patch.description !== undefined) asset.description = patch.description;
  if (patch.category !== undefined) asset.category = patch.category;
  if (patch.tags !== undefined) asset.tags = patch.tags;
  if (patch.usageCount !== undefined) asset.usageCount = patch.usageCount;
  if (patch.lastUsedAt !== undefined) asset.lastUsedAt = patch.lastUsedAt;
  asset.updatedAt = new Date().toISOString();
  saveStore();
  return asset;
}

export function removeAssetItem(id: string): boolean {
  const idx = store.assets.findIndex((a) => a.id === id);
  if (idx === -1) return false;
  const [removed] = store.assets.splice(idx, 1);
  try {
    if (removed.filePath && fs.existsSync(removed.filePath)) {
      fs.unlinkSync(removed.filePath);
    }
  } catch {
    // ignore file unlink error
  }
  saveStore();
  return true;
}
