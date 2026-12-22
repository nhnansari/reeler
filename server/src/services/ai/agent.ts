import { v4 as uuid } from 'uuid';
import {
  ChatMessage,
  MediaItem,
  ProviderId,
  getApiKey,
  getAgentById,
  getChat,
  getMediaById,
  getStore,
  getTemplateById,
  saveChat,
} from '../../config/store.js';
import { runGeminiAgent } from './gemini.js';
import { runOpenAICompatAgent } from './openaiCompat.js';
import { AgentEventEmitter } from './types.js';

const SYSTEM_PROMPT = `You are Reeler AI, an expert AI video director and meme/shorts editor inside Reeler Studio.
You have real tools to inspect the media library, search the internet for clips, download videos/audio from URLs, trim, convert to 9:16 Reels/Shorts format, add meme captions, change speed or apply speed ramping, animate manual keyframes (position/scale/rotation/opacity), add picture-in-picture overlays, apply color LUTs/filters, insert sound effects at timestamps, composite green-screen/chroma-key clips, stitch clips together, mix audio, and create new videos from prompts.

Guidelines:
- Always call list_project_media first if the user refers to "my clip", "the video", or existing media and you don't know its ID yet.
- Always call search_assets BEFORE search_clips or download_clip when you need reaction clips, memes, b-roll, sound effects (sfx), music, overlays, intros, or outros. If a matching asset exists in the reusable assets library, call use_asset to load it into the project and get its mediaId—do NOT re-download it.
- When you download or create a reusable clip, sound effect, music track, meme, overlay, or b-roll that could be helpful in future projects (not a one-off final export), call add_to_assets_library with a clear name, category, description, and searchable tags.
- When turning a large/long video into viral short reels, call find_viral_moments (which uses Local Whisper + audio/hook scoring) to find the best 15-60s segments, then trim_video -> convert_to_reel_format (9:16) -> add_auto_captions.
- When creating memes or shorts from a topic, check search_assets first; if not found, search_clips -> download_clip -> add_to_assets_library (if reusable), then create_top_bar_meme (for Instagram/Twitter-style solid top caption bar memes with optional grayscale) or convert_to_reel_format (9:16) -> add_meme_caption.
- Keep downloads short when possible (e.g. pass startTime and endTime if you only need a 5-15s clip). You can use get_video_subtitles first to inspect a YouTube video's transcript and timestamps without downloading the video.
- After finishing edits, clearly mention the created clip's name and ID so the user can preview and export it.
- Be concise, helpful, and creative.`;

function describeMediaList(ids: string[]): string {
  const items = ids
    .map((id) => getMediaById(id))
    .filter((m): m is MediaItem => Boolean(m));
  if (items.length === 0) return 'None';
  return items
    .map((m) => `- ${m.name} (mediaId="${m.id}", type=${m.type}, duration=${m.duration ?? 0}s, ${m.width ?? 0}x${m.height ?? 0})`)
    .join('\n');
}

export async function runStudioAgent(options: {
  message: string;
  chatId: string;
  messageId?: string;
  editId?: string;
  provider?: ProviderId;
  model?: string;
  templateId?: string;
  agentId?: string;
  additionalResourceIds?: string[];
  emit: AgentEventEmitter;
  signal?: AbortSignal;
}): Promise<ChatMessage> {
  const store = getStore();
  const provider = options.provider || store.settings.activeProvider;
  const model = options.model || store.settings.activeModel;
  const apiKey = getApiKey(provider);

  if (provider !== 'local' && !apiKey) {
    throw new Error(`No API key configured for ${provider}. Please open Settings and add your ${provider.toUpperCase()} API key.`);
  }

  const template = options.templateId ? getTemplateById(options.templateId) : undefined;
  const customAgent = options.agentId ? getAgentById(options.agentId) : undefined;
  const systemPrompt = customAgent ? customAgent.systemPrompt : SYSTEM_PROMPT;
  const extraIds = Array.isArray(options.additionalResourceIds) ? options.additionalResourceIds : [];

  const promptParts: string[] = [];
  if (template) {
    promptParts.push(
      `[ACTIVE TEMPLATE: "${template.name}" (defaultAspect=${template.defaultAspect})]`,
      template.description ? `Template Description: ${template.description}` : '',
      `Template Instructions:\n${template.prompt}`,
      `Template Resources:\n${describeMediaList(template.resourceMediaIds)}`,
      `Template Samples (reference examples):\n${describeMediaList(template.sampleMediaIds)}`,
    );
  }
  if (extraIds.length > 0) {
    promptParts.push(`User Additional Resources:\n${describeMediaList(extraIds)}`);
  }
  if (promptParts.length > 0) {
    promptParts.push(`User Request:\n${options.message}`);
  }

  const effectiveMessage = promptParts.length > 0 ? promptParts.filter(Boolean).join('\n\n') : options.message;

  const userMsg: ChatMessage = {
    id: options.messageId ?? uuid(),
    role: 'user',
    content: options.message,
    templateId: template?.id,
    templateName: template?.name,
    agentId: customAgent?.id,
    agentName: customAgent?.name,
    additionalResourceIds: extraIds,
    createdAt: new Date().toISOString(),
  };

  const saved = getChat(options.chatId)?.messages ?? [];
  const editIndex = options.editId ? saved.findIndex(m => m.id === options.editId && m.role === 'user') : saved.length;
  if (editIndex < 0) throw new Error('Message no longer exists. Reopen the chat to refresh it.');
  const history = saved.slice(0, editIndex);
  const historyForModel = history.map(m => {
    const ids = [
      ...(m.additionalResourceIds ?? []),
      ...(m.toolCalls ?? []).flatMap(tool => tool.createdMediaId ? [tool.createdMediaId] : []),
    ];
    const content = ids.length ? `${m.content}\nRelated media:\n${describeMediaList(ids)}` : m.content;
    return { role: m.role, content };
  });

  const turn = [...history, userMsg];
  saveChat(options.chatId, turn);

  const result =
    provider === 'gemini'
      ? await runGeminiAgent({
          apiKey,
          model,
          systemPrompt,
          history: historyForModel,
          userMessage: effectiveMessage,
          emit: options.emit,
          signal: options.signal,
        })
      : await runOpenAICompatAgent({
          provider,
          apiKey: provider === 'local' ? (apiKey || 'local') : apiKey,
          baseURL: provider === 'local' ? store.settings.localBaseUrl : undefined,
          model,
          systemPrompt,
          history: historyForModel,
          userMessage: effectiveMessage,
          emit: options.emit,
          signal: options.signal,
        });

  const assistantMsg: ChatMessage = {
    id: uuid(),
    role: 'assistant',
    content: result.content,
    provider,
    model,
    toolCalls: result.toolCalls,
    createdAt: new Date().toISOString(),
  };

  // A newer turn or an undo may have replaced this conversation while awaiting the model.
  if (options.signal?.aborted) {
    throw new Error('Request cancelled');
  }
  if (getChat(options.chatId)?.messages === turn) {
    saveChat(options.chatId, [...turn, assistantMsg]);
  } else {
    throw new Error('Conversation changed. Reopen the chat to refresh it.');
  }

  options.emit({
    type: 'assistant_message',
    id: assistantMsg.id,
    content: assistantMsg.content,
    provider,
    model,
    toolCalls: result.toolCalls,
  });
  options.emit({ type: 'done' });

  return assistantMsg;
}
