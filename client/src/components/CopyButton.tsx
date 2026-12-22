import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, X } from 'lucide-react';

interface CopyButtonProps {
  text: string;
  label: string;
  showLabel?: boolean;
}

export function CopyableNotice({ text, label = 'Copy error' }: { text: string; label?: string }) {
  return <span className="flex items-start justify-between gap-2">
    <span className="min-w-0 whitespace-pre-wrap break-words">{text}</span>
    <CopyButton text={text} label={label}/>
  </span>;
}

export function CopyButton({ text, label, showLabel }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (manual === null) return;
    dialog.current?.showModal();
    dialog.current?.querySelector('textarea')?.select();
  }, [manual]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Preserve the original Markdown or complete trace even when it isn't visible.
      setManual(text);
    }
  }

  return <>
    <button type="button" title={copied ? 'Copied' : label} aria-label={label} onClick={copy}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md p-1.5 text-xs hover:bg-white/10 hover:text-white">
      {copied ? <Check size={14} className="text-emerald-400"/> : <Copy size={14}/>}
      <span aria-live="polite" className={showLabel ? '' : 'sr-only'}>{copied ? 'Copied' : 'Copy'}</span>
    </button>
    {manual !== null && createPortal(
      <dialog ref={dialog} onClose={() => setManual(null)} aria-label={label}
        className="m-auto w-[min(90vw,32rem)] rounded-2xl border border-zinc-700 bg-zinc-900 p-4 text-zinc-100 backdrop:bg-black/60">
        <div className="mb-3 flex items-center justify-between gap-2 text-sm">
          Copy the selected text manually
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}><X size={18}/></button>
        </div>
        <textarea readOnly aria-label="Text to copy" value={manual}
          className="h-40 w-full rounded-lg bg-zinc-950 p-3 font-mono text-xs"/>
      </dialog>, document.body)}
  </>;
}
