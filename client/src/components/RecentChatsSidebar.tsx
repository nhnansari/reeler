import { useState } from 'react';
import {
  Cpu, FolderOpen, Layers, LayoutTemplate, MessageSquare, PanelLeftClose,
  Plus, Search, Settings, Sparkles, Trash2,
} from 'lucide-react';
import { ChatSession } from '../types';
import { StudioPage } from './Header';

interface RecentChatsSidebarProps {
  open: boolean;
  onClose: () => void;
  chats: Omit<ChatSession, 'messages'>[];
  activeChatId: string;
  onSelectChat: (id: string) => void;
  onNewChat: () => void;
  onDeleteChat: (id: string) => void;
  activePage: StudioPage;
  onSelectPage: (page: StudioPage) => void;
  onOpenTemplates: () => void;
  onOpenModels: () => void;
  onOpenSettings: () => void;
  mediaCount: number;
  assetsCount: number;
}

export function RecentChatsSidebar({
  open, onClose, chats, activeChatId, onSelectChat, onNewChat, onDeleteChat,
  activePage, onSelectPage, onOpenTemplates, onOpenModels, onOpenSettings, mediaCount, assetsCount,
}: RecentChatsSidebarProps) {
  const [filter, setFilter] = useState('');
  if (!open) return null;
  const visible = chats.filter(chat => `${chat.title} ${chat.id}`.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <aside className="rail">
      <div className="flex items-center justify-between h-16 shrink-0 px-1">
        <button onClick={() => onSelectPage('studio')} className="flex items-center gap-2 text-[22px] tracking-[-.05em] font-bold">
          <svg width="31" height="32" viewBox="0 0 31 32" fill="none" aria-hidden="true">
            <path fill="#9189ff" d="M2 7a5 5 0 0 1 5-5h12a10 10 0 0 1 4 19l6 9H18L9 16l11-5-18-4Z"/>
            <path fill="#b9b3ff" d="M2 9l14 6L2 22z"/>
            <path fill="#7266ff" d="M2 24l8-4v10H2z"/>
          </svg>
          Reeler
        </button>
        <button title="Collapse sidebar" onClick={onClose} className="text-zinc-400 hover:text-white p-1"><PanelLeftClose size={17}/></button>
      </div>
      <button className="new-chat" onClick={() => { setFilter(''); onSelectPage('studio'); onNewChat(); }}><Plus size={18}/>New chat</button>
      <nav>
        <h2>Workspace</h2>
        <button aria-current={activePage === 'studio'} onClick={() => onSelectPage('studio')}><Sparkles/>AI Director</button>
        <button aria-current={activePage === 'media'} onClick={() => onSelectPage('media')}><FolderOpen/>Media Library <span>{mediaCount}</span></button>
        <button aria-current={activePage === 'assets'} onClick={() => onSelectPage('assets')}><Layers/>Assets Library <span>{assetsCount}</span></button>
        <button aria-current={activePage === 'find-clips'} onClick={() => onSelectPage('find-clips')}><Search/>Find Clips</button>
        <button onClick={onOpenTemplates}><LayoutTemplate/>Templates</button>
      </nav>
      <div className="flex-1 min-h-36 mt-5 border-t border-white/8 pt-5 flex flex-col">
        <h2>Recent chats</h2>
        {chats.length > 3 && <input type="search" aria-label="Search chats" placeholder="Search chats…"
          className="mx-1 mb-2 px-2.5 py-2 rounded-lg text-xs border border-white/10 bg-zinc-950 focus:outline-violet-400"
          value={filter} onChange={e => setFilter(e.target.value)} />}
        {!chats.length && <p className="text-xs text-zinc-500 px-3 py-2">No recent chats yet</p>}
        {!!chats.length && !visible.length && <p className="text-xs text-zinc-500 px-3 py-2">No matching chats</p>}
        <div className="overflow-y-auto">
        {visible.map(chat => (
          <div key={chat.id} className="group flex items-center">
            <a className="rail-chat" aria-current={activePage === 'studio' && chat.id === activeChatId}
              title={`${chat.title} · ${new Date(chat.updatedAt).toLocaleString()}`}
              href={`?chat=${encodeURIComponent(chat.id)}`}
              onClick={e => {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                onSelectPage('studio');
                onSelectChat(chat.id);
              }}>
              <MessageSquare/><span className="min-w-0">
                <span className="block truncate">{chat.title}</span>
                <time className="block text-[10px] text-zinc-500" dateTime={chat.updatedAt}>
                  {new Date(chat.updatedAt).toLocaleString(undefined, {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'})}
                </time>
              </span>
            </a>
            <button title="Delete chat" onClick={() => onDeleteChat(chat.id)}
              className="p-1 hover:text-red-400 lg:opacity-0 group-hover:opacity-100 focus:opacity-100"><Trash2 size={15}/></button>
          </div>
        ))}
        </div>
      </div>
      <nav className="mt-4 pt-3 pb-4 border-t border-white/8">
        <button onClick={onOpenModels}><Cpu/>Models &amp; Status</button>
        <button aria-current={activePage === 'settings'} onClick={onOpenSettings}><Settings/>Settings</button>
      </nav>
    </aside>
  );
}
