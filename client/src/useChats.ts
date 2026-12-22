import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { ActiveChatRun, ChatMessage, ChatSession } from './types';

type Summary = Omit<ChatSession, 'messages'>;

function localDrafts(): Summary[] {
  const summaries: Summary[] = [];
  try {
    const prefix = 'reeler.draft.';
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const draft = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (!draft?.input?.trim() && !draft?.resources?.length) continue;
      summaries.push({ id: key.slice(prefix.length), title: `Draft: ${draft.input.trim().slice(0, 48) || 'Attachments'}`,
        updatedAt: draft.updatedAt || new Date().toISOString() });
    }
  } catch { /* Local drafts are optional. */ }
  return summaries;
}

function linkedChat() {
  return new URLSearchParams(location.search).get('chat');
}

function rememberChat(id: string, push: boolean, blank: boolean) {
  const url = new URL(location.href);
  url.searchParams.set('chat', id);
  if (push && linkedChat() !== id) history.pushState({ blank }, '', url);
  else history.replaceState({ blank }, '', url);
  try { localStorage.setItem('reeler.activeChatId', id); } catch { /* URL still works */ }
}

async function loadIndex() {
  let legacy: string | null = null;
  let last: string | null = null;
  try {
    legacy = localStorage.getItem('reeler.chats');
    last = localStorage.getItem('reeler.activeChatId');
  } catch { /* Server histories remain available. */ }
  if (legacy) {
    let chats: ChatSession[] = [];
    try { chats = JSON.parse(legacy); } catch { /* Leave the original data intact. */ }
    if (Array.isArray(chats) && chats.length) {
      await api.importChats(chats);
      localStorage.removeItem('reeler.chats');
    }
  }
  const { chats } = await api.listChats();
  const ids = new Set(chats.map(chat => chat.id));
  chats.push(...localDrafts().filter(d => !ids.has(d.id)));
  chats.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return { chats, last };
}

export function useChats() {
  const [chats, setChats] = useState<Summary[]>([]);
  const [activeChatId, setActiveChatId] = useState('');
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [activeRun, setActiveRun] = useState<ActiveChatRun | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const request = useRef(0);

  const open = useCallback(async (id: string, push = true, fresh = false) => {
    const token = ++request.current;
    setError('');
    setActiveChatId(id);
    if (!/^[\w-]{1,100}$/.test(id)) {
      setError('Invalid chat link.');
      return;
    }
    rememberChat(id, push, fresh);
    setMessages(null);
    setActiveRun(null);
    if (fresh) {
      setMessages([]);
      return;
    }
    try {
      const chat = await api.getChat(id);
      if (request.current !== token) return;
      setMessages(chat.messages);
      setActiveRun(chat.activeRun ?? null);
      if (chat.messages.length) {
        const summary = { id, title: chat.title, updatedAt: chat.updatedAt };
        setChats(prev => [summary, ...prev.filter(item => item.id !== id)]
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)));
      }
    } catch (err) {
      if (request.current !== token) return;
      if (err instanceof ApiError && err.status === 404 && localDrafts().some(d => d.id === id)) {
        setMessages([]);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load chat.');
      }
    }
  }, []);

  const newChat = useCallback(() => open(crypto.randomUUID(), true, true), [open]);

  useEffect(() => {
    const token = ++request.current;
    setError('');
    loadIndex().then(({ chats, last }) => {
      if (request.current !== token) return;
      setChats(chats);
      const id = linkedChat() || last || chats.find(chat => chat.id === 'legacy')?.id;
      if (!id) return open(crypto.randomUUID(), false, true);
      const blank = (!linkedChat() || history.state?.blank) && !chats.some(chat => chat.id === id);
      return open(id, false, blank);
    }).catch(err => {
      if (request.current === token) setError(err.message);
    });
    const onPop = () => {
      const id = linkedChat();
      if (id) open(id, false, history.state?.blank);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      request.current++;
      window.removeEventListener('popstate', onPop);
    };
  }, [open, retry]);

  const deleteChat = async (id: string) => {
    try {
      await api.deleteChat(id);
      setChats(prev => prev.filter(chat => chat.id !== id));
      if (linkedChat() === id) newChat();
      try {
        sessionStorage.removeItem(`reeler.recovery.${id}`);
        localStorage.removeItem(`reeler.draft.${id}`);
      } catch { /* Browser storage may be disabled. */ }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete chat.');
    }
  };

  const updateMessages = useCallback((next: ChatMessage[], draftTitle?: string) => {
    if (linkedChat() !== activeChatId) return;
    if (next.length && history.state?.blank) history.replaceState({ blank: false }, '');
    setMessages(next);
    const first = next.find(m => m.role === 'user')?.content;
    const label = first || (draftTitle ? `Draft: ${draftTitle}` : '');
    setChats(prev => {
      const others = prev.filter(chat => chat.id !== activeChatId);
      if (!label) return others;
      const title = label.slice(0, 48) + (label.length > 48 ? '…' : '');
      return [{ id: activeChatId, title, updatedAt: new Date().toISOString() }, ...others];
    });
  }, [activeChatId]);

  return { chats, activeChatId, messages, activeRun, error, retry: () => setRetry(n => n + 1),
    open, newChat, deleteChat, updateMessages };
}
