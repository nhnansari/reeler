import { ComponentPropsWithoutRef, RefObject, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AtSign, Image, Music, Video } from 'lucide-react';
import { MediaItem } from '../types';

export function mentionText(item: MediaItem) {
  const name = item.name || item.filename;
  return `@${/^[\w.-]+$/.test(name) ? name : JSON.stringify(name)}`;
}

// Match complete tokens so removing @clip doesn't also remove @clip.mp4.
const tokens = /(?<!\S)@(?:"(?:\\.|[^"\\])*"|[\w.-]*[\w-])/g;

export function withoutMention(text: string, item: MediaItem) {
  return text.replace(tokens, token => token === mentionText(item) ? '' : token);
}

function syncMentions(media: MediaItem[], resources: string[], before: string, after: string) {
  if (!before.includes('@') && !after.includes('@')) return resources;
  const oldTokens = new Set(before.match(tokens));
  const newTokens = new Set(after.match(tokens));
  const next = new Set(resources);
  const candidates = new Map<string, MediaItem | null>();
  for (const item of media) {
    const token = mentionText(item);
    if (oldTokens.has(token) && !newTokens.has(token)) next.delete(item.id);
    if (newTokens.has(token) && !oldTokens.has(token)) {
      // Identically named files must be chosen explicitly from the picker.
      candidates.set(token, candidates.has(token) ? null : item);
    }
  }
  for (const item of candidates.values()) if (item) next.add(item.id);
  return [...next];
}

interface Props extends Omit<ComponentPropsWithoutRef<'textarea'>, 'onChange' | 'value'> {
  media: MediaItem[];
  resources: string[];
  value: string;
  onChange: (text: string, resources: string[]) => void;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
}

export function MentionTextarea({ media, resources, value, onChange, textareaRef, onKeyDown, ...props }: Props) {
  const localRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? localRef;
  const listId = useId();
  const [query, setQuery] = useState<{ start: number; end: number; term: string } | null>(null);
  const [index, setIndex] = useState(0);
  const matches = query ? media.filter(item =>
    [item.name, item.filename].some(name => name.toLowerCase().includes(query.term))
  ) : [];

  function search(el: HTMLTextAreaElement) {
    const end = el.selectionStart;
    const match = el.value.slice(0, end).match(/(?:^|\s)@([^@\n"]*)$/);
    if (!match || end !== el.selectionEnd || document.activeElement !== el) {
      setQuery(null);
      return;
    }
    const start = end - match[1].length - 1;
    if (media.some(item => resources.includes(item.id) &&
      el.value.slice(start, end).startsWith(mentionText(item) + ' '))) {
      setQuery(null);
      return;
    }
    setQuery({ start, end, term: match[1].toLowerCase() });
    setIndex(0);
  }

  function choose(item: MediaItem) {
    if (!query) return;
    const before = value.slice(0, query.start) + mentionText(item) + ' ';
    const text = before + value.slice(query.end);
    const next = syncMentions(media, resources, value, text);
    onChange(text, next.includes(item.id) ? next : [...next, item.id]);
    setQuery(null);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(before.length, before.length);
    });
  }

  useEffect(() => {
    if (!query) return;
    const dismiss = () => setQuery(null);
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', dismiss);
    return () => {
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', dismiss);
    };
  }, [query]);

  useEffect(() => {
    if (query) document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: 'nearest' });
  }, [query, index, listId]);

  const rect = query && ref.current?.getBoundingClientRect();
  const above = rect && rect.top > 215;
  return <>
    <textarea {...props} ref={ref} value={value}
      aria-autocomplete="list" aria-controls={query ? listId : undefined}
      aria-activedescendant={query && matches[index] ? `${listId}-${index}` : undefined}
      onBlur={() => setQuery(null)}
      onClick={e => search(e.currentTarget)}
      onChange={e => {
        const text = e.currentTarget.value;
        onChange(text, syncMentions(media, resources, value, text));
        search(e.currentTarget);
      }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (query) {
          if (e.key === 'Escape') {
            e.preventDefault();
            setQuery(null);
            return;
          }
          if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
            return;
          }
          if (!e.shiftKey && (e.key === 'Enter' || e.key === 'Tab') && matches[index]) {
            e.preventDefault();
            choose(matches[index]);
            return;
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            setQuery(null);
            return;
          }
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) setQuery(null);
        }
        onKeyDown?.(e);
      }}
    />
    {rect && createPortal(
      <div role="listbox" id={listId} aria-label="Mention a file"
        onMouseDown={e => e.preventDefault()}
        style={{ left: rect.left, width: Math.min(rect.width, 380),
          ...(above ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
          maxHeight: Math.min(240, (above ? rect.top : window.innerHeight - rect.bottom) - 14) }}
        className="fixed z-50 overflow-y-auto bg-zinc-900 text-zinc-100 rounded-xl border border-zinc-700 shadow-2xl p-1.5">
        <div className="flex items-center gap-2 text-xs text-zinc-400 p-2"><AtSign size={14}/>Media Library</div>
        {!matches.length && <p className="p-2 text-xs text-zinc-400">{media.length ? 'No matching files' : 'No files in your library'}</p>}
        {matches.map((item, i) => {
          const Icon = item.type === 'video' ? Video : item.type === 'image' ? Image : Music;
          return <button type="button" key={item.id} id={`${listId}-${i}`} role="option" aria-selected={index === i}
            tabIndex={-1} onClick={() => choose(item)}
            className="w-full flex gap-2.5 items-center px-2 py-2 text-left text-xs rounded-lg hover:bg-zinc-800 aria-selected:bg-violet-500/20">
            <Icon size={16} className="text-violet-400"/>
            <span className="flex-1 truncate">{item.name || item.filename}</span>
            <span className="text-[10px] text-zinc-400">{item.type} · {item.id.slice(0, 6)}</span>
          </button>;
        })}
      </div>, document.body)}
  </>;
}
