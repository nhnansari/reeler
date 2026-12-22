import { Router, Response } from 'express';
import { v4 as uuid } from 'uuid';
import { ChatMessage, ChatSession, CustomAgent, ProviderId, getAgentById, getChat, getStore, saveChat, saveStore } from '../config/store.js';
import { runStudioAgent } from '../services/ai/agent.js';
import { ActiveRunState, getActiveRun, getActiveRunSnapshot, startChatRun, stopChatRun } from '../services/ai/runs.js';
import { AgentEvent } from '../services/ai/types.js';

export const agentRouter = Router();

function validHistory(value: unknown): value is ChatMessage[] {
  return Array.isArray(value) && value.every(m =>
    m && (m.role === 'user' || m.role === 'assistant') &&
    typeof m.id === 'string' && typeof m.content === 'string' &&
    typeof m.createdAt === 'string' &&
    (m.additionalResourceIds === undefined || (Array.isArray(m.additionalResourceIds) &&
      m.additionalResourceIds.every((id: unknown) => typeof id === 'string'))) &&
    (m.toolCalls === undefined || Array.isArray(m.toolCalls))
  );
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
}

function staleChat(id: string, lastMessageId: unknown) {
  const saved = getChat(id)?.messages ?? [];
  return lastMessageId !== undefined && lastMessageId !== (saved[saved.length - 1]?.id ?? null);
}

function summary({ id, messages, updatedAt }: ChatSession) {
  const first = messages.find(m => m.role === 'user')?.content || 'New chat';
  return { id, title: first.slice(0, 48) + (first.length > 48 ? '…' : ''), updatedAt };
}

agentRouter.get('/chats', (_req, res) => {
  res.json({ chats: getStore().chats.filter(chat => chat.messages.length).map(summary) });
});

// Bring pre-session browser histories into the project once, without replacing newer work.
agentRouter.post('/chats/import', (req, res) => {
  const chats: ChatSession[] = req.body?.chats;
  if (!Array.isArray(chats) || !chats.every(c => validId(c?.id) && validHistory(c.messages)
    && typeof c.updatedAt === 'string' && Number.isFinite(Date.parse(c.updatedAt)))) {
    res.status(400).json({ error: 'Invalid saved conversations' });
    return;
  }
  const store = getStore();
  for (const { id, messages, updatedAt } of chats) {
    if (getChat(id) || !messages.length) continue;
    const legacy = getChat('legacy');
    if (legacy && legacy.messages.length === messages.length && messages.every((m, i) =>
      legacy.messages[i].role === m.role && legacy.messages[i].content === m.content)) {
      store.chats = store.chats.filter(chat => chat !== legacy);
    }
    store.chats.push({ id, messages, updatedAt });
  }
  store.chats.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  saveStore();
  res.json({ ok: true });
});

agentRouter.get('/chats/:id', (req, res) => {
  const chat = getChat(req.params.id);
  const activeRun = getActiveRunSnapshot(req.params.id);
  if (!chat && !activeRun) {
    res.status(404).json({ error: 'Chat not found. It may have been deleted.' });
    return;
  }
  const base = chat
    ? { ...summary(chat), messages: chat.messages }
    : { id: req.params.id, title: 'New chat', updatedAt: new Date().toISOString(), messages: [] };
  res.json({ ...base, activeRun });
});

function attachRunStream(res: Response, run: ActiveRunState, sendInitialSync: boolean) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let closed = false;
  const heartbeat = setInterval(() => {
    if (!closed && !res.writableEnded) {
      res.write(': keep-alive\n\n');
    }
  }, 15_000);

  const listener = (event: AgentEvent) => {
    if (closed || res.writableEnded) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
    if (event.type === 'done') {
      cleanup();
      if (!res.writableEnded) {
        res.end();
      }
    }
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    run.subscribers.delete(listener);
  };

  res.on('close', cleanup);
  run.subscribers.add(listener);

  if (sendInitialSync) {
    const syncEvent: AgentEvent = {
      type: 'sync',
      statusText: run.statusText,
      traces: run.traces.map((t) => ({ ...t })),
    };
    res.write(`data: ${JSON.stringify(syncEvent)}\n\n`);
  }
}

agentRouter.get('/chats/:id/stream', (req, res) => {
  if (!validId(req.params.id)) {
    res.status(400).json({ error: 'Invalid chat ID' });
    return;
  }
  const run = getActiveRun(req.params.id);
  if (!run) {
    res.status(204).end();
    return;
  }
  attachRunStream(res, run, true);
});

agentRouter.post('/chats/:id/stop', (req, res) => {
  if (!validId(req.params.id)) {
    res.status(400).json({ error: 'Invalid chat ID' });
    return;
  }
  const stopped = stopChatRun(req.params.id);
  res.json({ ok: true, stopped });
});

agentRouter.put(['/chats/:id', '/history'], (req, res) => {
  const rawId = req.params.id;
  const id = Array.isArray(rawId) ? rawId[0] : (rawId ?? 'legacy');
  const messages = req.body?.messages;
  if (!validId(id) || !validHistory(messages)) {
    res.status(400).json({ error: 'Invalid chat history' });
    return;
  }
  if (staleChat(id, req.body.lastMessageId)) {
    res.status(409).json({ error: 'Chat changed elsewhere. Reopen it before editing.' });
    return;
  }
  stopChatRun(id);
  saveChat(id, messages);
  res.json({ ok: true });
});

agentRouter.get('/history', (_req, res) => {
  res.json({ messages: getChat('legacy')?.messages ?? [] });
});

agentRouter.delete(['/chats/:id', '/history'], (req, res) => {
  const store = getStore();
  const rawId = req.params.id;
  const id = Array.isArray(rawId) ? rawId[0] : (rawId ?? 'legacy');
  stopChatRun(id);
  store.chats = store.chats.filter(chat => chat.id !== id);
  saveStore();
  res.json({ ok: true });
});

agentRouter.get('/agents', (_req, res) => {
  res.json({ agents: getStore().agents });
});

agentRouter.post('/agents', (req, res) => {
  const { name, description, systemPrompt } = req.body as {
    name?: string;
    description?: string;
    systemPrompt?: string;
  };
  if (!name?.trim() || !systemPrompt?.trim()) {
    res.status(400).json({ error: 'Agent name and system instructions are required' });
    return;
  }
  const now = new Date().toISOString();
  const agent: CustomAgent = {
    id: `agent-${uuid().slice(0, 8)}`,
    name: name.trim(),
    description: (description || '').trim(),
    systemPrompt: systemPrompt.trim(),
    createdAt: now,
    updatedAt: now,
  };
  getStore().agents.unshift(agent);
  saveStore();
  res.status(201).json({ agent });
});

agentRouter.put('/agents/:id', (req, res) => {
  const agent = getAgentById(req.params.id);
  if (!agent) {
    res.status(404).json({ error: 'Agent not found' });
    return;
  }
  const { name, description, systemPrompt } = req.body as {
    name?: string;
    description?: string;
    systemPrompt?: string;
  };
  if (name !== undefined && !name.trim()) {
    res.status(400).json({ error: 'Agent name cannot be empty' });
    return;
  }
  if (systemPrompt !== undefined && !systemPrompt.trim()) {
    res.status(400).json({ error: 'System instructions cannot be empty' });
    return;
  }
  if (name !== undefined) agent.name = name.trim();
  if (description !== undefined) agent.description = description.trim();
  if (systemPrompt !== undefined) agent.systemPrompt = systemPrompt.trim();
  agent.updatedAt = new Date().toISOString();
  saveStore();
  res.json({ agent });
});

agentRouter.delete('/agents/:id', (req, res) => {
  const store = getStore();
  const idx = store.agents.findIndex((a) => a.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Agent not found' });
    return;
  }
  store.agents.splice(idx, 1);
  saveStore();
  res.json({ ok: true });
});

agentRouter.post('/chat', async (req, res) => {
  const { chatId = 'legacy', messageId, editId, lastMessageId } = req.body;
  if (!validId(chatId) || (messageId !== undefined && !validId(messageId)) ||
    (editId !== undefined && !validId(editId))) {
    res.status(400).json({ error: 'Invalid chat or message ID' });
    return;
  }
  if (staleChat(chatId, lastMessageId)) {
    res.status(409).json({ error: 'Chat changed elsewhere. Reopen it before sending.' });
    return;
  }
  const { message, provider, model, templateId, agentId, additionalResourceIds } = req.body as {
    message?: string;
    provider?: ProviderId;
    model?: string;
    templateId?: string;
    agentId?: string;
    additionalResourceIds?: string[];
  };

  if (!message || !message.trim()) {
    res.status(400).json({ error: 'Message is required' });
    return;
  }

  if (getActiveRun(chatId)) {
    res.status(409).json({ error: 'A response is already in progress for this chat.' });
    return;
  }

  const run = startChatRun(chatId, (emit, signal) =>
    runStudioAgent({
      message: message.trim(),
      chatId,
      messageId,
      editId,
      provider,
      model,
      templateId,
      agentId,
      additionalResourceIds,
      emit,
      signal,
    }),
  );

  attachRunStream(res, run, false);
});
