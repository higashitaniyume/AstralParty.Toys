/**
 * Splits large changelog Markdown documents (100–200 KB+) along top-level `## ` version headings
 * without breaking fenced code blocks or truncating content.
 *
 * Allows ChangelogModal to render the latest releases synchronously on frame 0 (< 10 ms)
 * while hydrating older historical versions progressively with `content-visibility: auto`.
 */

export interface ChangelogSection {
  /** Stable key combining section index and heading text. */
  key: string;
  /** Heading text (or empty string for the intro preamble before the first `## `). */
  heading: string;
  /** Exact Markdown slice for this section. */
  markdown: string;
}

/**
 * Splits a Markdown document into logical `## ` sections while respecting fenced code blocks.
 */
export function splitChangelogSections(markdown: string): ChangelogSection[] {
  const source = markdown || '';
  if (!source.trim()) return [];

  const lines = source.split('\n');
  const sections: ChangelogSection[] = [];
  let currentLines: string[] = [];
  let currentHeading = '';
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  const flush = () => {
    if (currentLines.length === 0) return;
    const chunk = currentLines.join('\n');
    if (chunk.trim().length > 0) {
      sections.push({
        key: `${sections.length}:${currentHeading}`,
        heading: currentHeading,
        markdown: chunk,
      });
    }
    currentLines = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmedStart = line.trimStart();

    // Track fenced code blocks (``` or ~~~) so comments starting with `## ` inside code never split.
    const fenceMatch = trimmedStart.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      const ch = marker[0] as '`' | '~';
      if (fenceChar === null) {
        fenceChar = ch;
        fenceLen = marker.length;
      } else if (fenceChar === ch && marker.length >= fenceLen && trimmedStart.slice(marker.length).trim() === '') {
        fenceChar = null;
        fenceLen = 0;
      }
      currentLines.push(line);
      continue;
    }

    if (fenceChar === null && /^##\s+/.test(line) && currentLines.length > 0) {
      flush();
      currentHeading = line.replace(/^##\s+/, '').trim().slice(0, 64);
    } else if (currentLines.length === 0 && /^##\s+/.test(line)) {
      currentHeading = line.replace(/^##\s+/, '').trim().slice(0, 64);
    }

    currentLines.push(line);
  }

  flush();
  return sections;
}
