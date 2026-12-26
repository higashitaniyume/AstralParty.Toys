import { memo } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { createLowlight } from 'lowlight';
import { toText } from 'hast-util-to-text';
import { visit } from 'unist-util-visit';
import bash from 'highlight.js/lib/languages/bash';
import csharp from 'highlight.js/lib/languages/csharp';
import diff from 'highlight.js/lib/languages/diff';
import ini from 'highlight.js/lib/languages/ini';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import powershell from 'highlight.js/lib/languages/powershell';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import 'highlight.js/styles/github-dark.min.css';
import '@/styles/markdown.css';
import { post } from '@/bridge/host';

const lowlight = createLowlight({
  bash,
  csharp,
  diff,
  ini,
  javascript,
  json,
  powershell,
  typescript,
  xml,
  yaml,
});

lowlight.registerAlias({
  bash: ['sh', 'shell', 'zsh'],
  csharp: ['cs', 'c#', 'dotnet'],
  ini: ['toml', 'cfg', 'conf'],
  javascript: ['js', 'jsx', 'mjs', 'cjs'],
  powershell: ['ps', 'ps1', 'pwsh'],
  typescript: ['ts', 'tsx'],
  xml: ['html', 'xhtml', 'svg', 'csproj', 'props'],
  yaml: ['yml'],
});

type LowlightRoot = ReturnType<typeof lowlight.highlight>;

interface HastElementLike {
  type: 'element';
  tagName: string;
  properties?: Record<string, unknown>;
  children: unknown[];
}

function isHastElement(node: unknown): node is HastElementLike {
  return (
    Boolean(node) &&
    typeof node === 'object' &&
    (node as { type?: unknown }).type === 'element' &&
    typeof (node as { tagName?: unknown }).tagName === 'string'
  );
}

function extractLanguage(node: HastElementLike): string | null | false {
  const classes = node.properties?.className;
  if (!Array.isArray(classes)) return null;
  for (const raw of classes) {
    const value = String(raw);
    if (value === 'no-highlight' || value === 'nohighlight') return false;
    if (value.startsWith('language-')) return value.slice(9);
    if (value.startsWith('lang-')) return value.slice(5);
  }
  return null;
}

function rehypePrunedHighlight() {
  return (tree: LowlightRoot) => {
    visit(tree, 'element', (rawNode, _index, rawParent) => {
      if (!isHastElement(rawNode) || !isHastElement(rawParent)) return;
      if (rawNode.tagName !== 'code' || rawParent.tagName !== 'pre') return;

      const lang = extractLanguage(rawNode);
      if (lang === false || !lang) return;

      const classList = Array.isArray(rawNode.properties?.className)
        ? [...rawNode.properties.className]
        : [];
      if (!classList.includes('hljs')) classList.unshift('hljs');
      rawNode.properties = { ...rawNode.properties, className: classList };

      const text = toText(rawNode as unknown as Parameters<typeof toText>[0], { whitespace: 'pre' });
      try {
        const result = lowlight.highlight(lang, text, { prefix: 'hljs-' });
        const children = result.children.filter((child) => child.type !== 'doctype');
        if (children.length > 0) {
          (rawNode as HastElementLike).children = children;
        }
      } catch {
        // Ignore unregistered languages gracefully (matches ignoreMissing: true)
      }
    });
  };
}

const REMARK_PLUGINS = [remarkGfm];
const REHYPE_PLUGINS_WITH_HIGHLIGHT = [rehypePrunedHighlight];
const EMPTY_REHYPE_PLUGINS: never[] = [];

const MARKDOWN_COMPONENTS: Components = {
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
};

export interface MarkdownViewProps {
  markdown: string;
  className?: string;
}

/**
 * Synchronous, memoized GFM Markdown renderer.
 * Skips the highlight.js AST pass automatically when no fenced code blocks are present.
 */
export const MarkdownView = memo(function MarkdownView({
  markdown,
  className = '',
}: MarkdownViewProps) {
  const source = markdown || '';
  const hasCodeFence = source.includes('```') || source.includes('~~~');

  return (
    <div className={`markdown-body ${className}`.trim()}>
      <Markdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={hasCodeFence ? REHYPE_PLUGINS_WITH_HIGHLIGHT : EMPTY_REHYPE_PLUGINS}
        components={MARKDOWN_COMPONENTS}
      >
        {source}
      </Markdown>
    </div>
  );
});
