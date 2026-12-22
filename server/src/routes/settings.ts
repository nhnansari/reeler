import { Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import {
  PROVIDER_MODELS,
  ProviderId,
  StudioSettings,
  getApiKey,
  getStore,
  maskKey,
  saveStore,
} from '../config/store.js';

export const settingsRouter = Router();

const VALID_PROVIDERS: ProviderId[] = ['gemini', 'openai', 'deepseek', 'orcarouter', 'local'];

function getOpenAICompatBaseUrl(provider: ProviderId): string | undefined {
  if (provider === 'deepseek') return 'https://api.deepseek.com';
  if (provider === 'orcarouter') return 'https://api.orcarouter.ai/v1';
  if (provider === 'local') return getStore().settings.localBaseUrl || 'http://localhost:11434/v1';
  return undefined;
}

function buildKeysStatus(keys: StudioSettings['keys']) {
  return {
    gemini: { configured: Boolean(keys.gemini), masked: maskKey(keys.gemini) },
    openai: { configured: Boolean(keys.openai), masked: maskKey(keys.openai) },
    deepseek: { configured: Boolean(keys.deepseek), masked: maskKey(keys.deepseek) },
    orcarouter: { configured: Boolean(keys.orcarouter), masked: maskKey(keys.orcarouter) },
    local: { configured: true, masked: 'No key needed' },
  };
}

settingsRouter.get('/', (_req, res) => {
  const { settings } = getStore();
  res.json({
    activeProvider: settings.activeProvider,
    activeModel: settings.activeModel,
    localBaseUrl: settings.localBaseUrl,
    keys: buildKeysStatus(settings.keys),
    availableModels: PROVIDER_MODELS,
  });
});

settingsRouter.put('/', (req, res) => {
  const store = getStore();
  const body = req.body as {
    keys?: Partial<Record<ProviderId, string>>;
    clearKeys?: ProviderId[];
    activeProvider?: ProviderId;
    activeModel?: string;
    localBaseUrl?: string;
  };

  if (body.clearKeys) {
    for (const p of body.clearKeys) {
      if (p in store.settings.keys) {
        store.settings.keys[p] = '';
      }
    }
  }

  if (body.keys) {
    for (const p of VALID_PROVIDERS) {
      const val = body.keys[p];
      if (typeof val === 'string' && val.trim().length > 0 && !val.includes('••••')) {
        store.settings.keys[p] = val.trim();
      }
    }
  }

  if (body.activeProvider && VALID_PROVIDERS.includes(body.activeProvider)) {
    store.settings.activeProvider = body.activeProvider;
    if (!body.activeModel) {
      const providerModels = PROVIDER_MODELS[body.activeProvider];
      if (!providerModels.some((m) => m.id === store.settings.activeModel)) {
        store.settings.activeModel = providerModels[0]?.id || store.settings.activeModel;
      }
    }
  }

  if (typeof body.activeModel === 'string' && body.activeModel.trim()) {
    store.settings.activeModel = body.activeModel.trim();
  }

  if (typeof body.localBaseUrl === 'string' && body.localBaseUrl.trim()) {
    store.settings.localBaseUrl = body.localBaseUrl.trim().replace(/\/+$/, '');
  }

  saveStore();
  res.json({
    ok: true,
    activeProvider: store.settings.activeProvider,
    activeModel: store.settings.activeModel,
    localBaseUrl: store.settings.localBaseUrl,
    keys: buildKeysStatus(store.settings.keys),
  });
});

settingsRouter.post('/test', async (req, res) => {
  const { provider, apiKey, baseUrl } = req.body as { provider: ProviderId; apiKey?: string; baseUrl?: string };
  if (!provider || !VALID_PROVIDERS.includes(provider)) {
    res.status(400).json({ ok: false, error: 'Invalid provider' });
    return;
  }

  if (provider === 'local') {
    const targetUrl = (baseUrl && baseUrl.trim()) || getOpenAICompatBaseUrl('local')!;
    try {
      const client = new OpenAI({ apiKey: 'local', baseURL: targetUrl });
      const list = await client.models.list();
      const modelIds = list.data.map((m) => m.id).slice(0, 10);
      res.json({
        ok: true,
        models: modelIds,
        message: modelIds.length > 0
          ? `Connected to local LLM (${targetUrl})! Found models: ${modelIds.join(', ')}`
          : `Connected to local LLM (${targetUrl})!`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({
        ok: false,
        error: `Could not connect to local server at ${targetUrl}: ${message}`,
      });
    }
    return;
  }

  const keyToTest = apiKey && !apiKey.includes('••••') ? apiKey.trim() : getApiKey(provider);
  if (!keyToTest) {
    res.status(400).json({ ok: false, error: `No API key provided for ${provider}` });
    return;
  }

  try {
    if (provider === 'gemini') {
      const ai = new GoogleGenAI({ apiKey: keyToTest });
      await ai.models.list();
    } else {
      const client = new OpenAI({
        apiKey: keyToTest,
        baseURL: getOpenAICompatBaseUrl(provider),
      });
      await client.models.list();
    }
    res.json({ ok: true, message: `${provider.toUpperCase()} API key is valid!` });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ ok: false, error: message });
  }
});
