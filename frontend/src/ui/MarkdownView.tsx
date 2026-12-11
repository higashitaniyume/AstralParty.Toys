import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { post } from '@/bridge/host';

export function MarkdownView({
  markdown,
  className = '',
}: {
  markdown: string;
  className?: string;
}) {
  return (
    <div className={`markdown-body ${className}`.trim()}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { ignoreMissing: true }]]}
        components={{
          a: ({ href, children, ...props }) => (
            <a
              {...props}
              href={href}
              rel="noopener noreferrer"
              onClick={(e) => {
                if (href && /^https?:\/\//i.test(href)) {
                  e.preventDefault();
                  post({ type: 'openBrowser', url: href });
                  return;
                }
                if (!href || !href.startsWith('#')) {
                  e.preventDefault();
                }
              }}
            >
              {children}
            </a>
          ),
        }}
      >
        {markdown || ''}
      </Markdown>
    </div>
  );
}
