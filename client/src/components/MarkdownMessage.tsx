import { memo } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { CopyButton } from './CopyButton';

const components: Components = {
  a: ({ href, children }) => href
    ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    : <>{children}</>,
  img: ({ src, alt }) => typeof src === 'string' && src
    ? <img src={src} alt={alt ?? ''} loading="lazy" referrerPolicy="no-referrer" />
    : <>{alt}</>,
  table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
  pre: ({ node, children }) => {
    const code = node?.children[0];
    const value = code?.type === 'element' && code.children[0];
    const text = value && value.type === 'text' ? value.value.replace(/\n$/, '') : '';
    const language = code?.type === 'element' && String(code.properties.className ?? '').replace(/^language-/, '');
    return (
      <div className="code-block">
        <div className="flex items-center justify-between gap-4 border-b border-white/10 px-3 py-1 text-xs text-zinc-400">
          <span>{language || 'Code'}</span>
          <CopyButton text={text} label="Copy code" showLabel/>
        </div>
        <pre>{children}</pre>
      </div>
    );
  },
};

export default memo(function MarkdownMessage({ text }: { text: string }) {
  return (
    <div className="chat-markdown">
      <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}>{text}</Markdown>
    </div>
  );
});
