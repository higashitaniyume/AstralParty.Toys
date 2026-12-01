import { useMemo } from 'react';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js';

const markedInstance = new Marked({
  breaks: true,
  gfm: true,
});

function highlightHtmlCodeBlocks(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const codeEl of template.content.querySelectorAll('pre > code')) {
    const classMatch = /language-([A-Za-z0-9_+-]+)/.exec(codeEl.className);
    const lang = classMatch?.[1];
    const source = codeEl.textContent ?? '';
    try {
      const highlighted =
        lang && hljs.getLanguage(lang)
          ? hljs.highlight(source, { language: lang }).value
          : hljs.highlightAuto(source).value;
      codeEl.innerHTML = highlighted;
      codeEl.classList.add('hljs');
    } catch {
      // Leave unhighlighted on unknown language errors
    }
  }
  return template.innerHTML;
}

export function MarkdownView({
  markdown,
  className = '',
}: {
  markdown: string;
  className?: string;
}) {
  const safeHtml = useMemo(() => {
    const rawHtml = markedInstance.parse(markdown || '', { async: false });
    const sanitized = DOMPurify.sanitize(rawHtml);
    return highlightHtmlCodeBlocks(sanitized);
  }, [markdown]);

  return (
    <div
      className={`markdown-body ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
}
