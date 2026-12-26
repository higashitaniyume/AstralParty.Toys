import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { I18nProvider } from '@/i18n/context';
import { splitChangelogSections } from '@/features/shell/changelogSections';
import { ChangelogModal } from '@/features/shell/ChangelogModal';
import { useAppStore } from '@/stores/appStore';
import { MarkdownView } from '@/ui/MarkdownView';
import { useWebViewTestHarness } from './testHostHarness';

function buildLargeChangelog(prefix: string, releaseCount: number): string {
  const parts = [`# 更新日志 / Changelog\n\n欢迎使用 ${prefix}！\n`];
  for (let i = releaseCount; i >= 1; i--) {
    parts.push(
      `## [v${i}.0.0] - 2026-12-${String((i % 28) + 1).padStart(2, '0')}\n\n` +
        `### 新增与改进\n\n` +
        `- **${prefix} 版本 ${i} 核心优化**：${'详细变更说明内容文本，用于模拟大型更新日志。'.repeat(6)}\n` +
        `- 修复了版本 ${i} 中的边界问题并提升响应速度。\n`,
    );
  }
  return parts.join('\n');
}

describe('Eager page loading & fast progressive changelog rendering', () => {
  useWebViewTestHarness();

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('splits large changelogs along ## headings without breaking fenced code blocks', () => {
    const md =
      '# 更新日志\n\n导言段落。\n\n' +
      '## [v3.3.0] - 2026-12-25\n\n' +
      '```bash\n## this is a bash comment inside fence, not a section\necho hello\n```\n\n' +
      '正文内容。'.repeat(400) +
      '\n\n## [v3.2.0] - 2026-12-20\n\n' +
      '- 旧版本记录。\n'.repeat(120);

    const sections = splitChangelogSections(md);
    expect(sections).toHaveLength(3);
    expect(sections[0]!.heading).toBe('');
    expect(sections[1]!.heading).toBe('[v3.3.0] - 2026-12-25');
    expect(sections[1]!.markdown).toContain('## this is a bash comment inside fence');
    expect(sections[2]!.heading).toBe('[v3.2.0] - 2026-12-20');
    expect(sections.map((s) => s.markdown).join('\n')).toBe(md);
  });

  it('renders MarkdownView synchronously without Suspense fallback and highlights fenced code blocks', () => {
    const { container, rerender } = render(
      <MarkdownView markdown={'## 快速标题\n\n普通正文内容，无代码块。'} />,
    );
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: '快速标题' })).toBeInTheDocument();

    rerender(<MarkdownView markdown={'```ts\nconst answer: number = 42;\n```'} />);
    expect(container.querySelector('code.hljs')).toBeInTheDocument();
  });

  it('opens large dual-tab ChangelogModal instantaneously on Frame 0, hydrates progressively, and preserves tabs across switches', () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        rafQueue.push(cb);
        return rafQueue.length;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const appMd = buildLargeChangelog('Toys', 24);
    const loaderMd = buildLargeChangelog('CesiumLoader', 20);

    useAppStore.getState().openChangelogModal({
      trigger: 'manual',
      defaultTab: 'app',
      isAutoPopup: false,
      autoChangelogPopup: true,
      appPrevVersion: '3.2.4',
      appCurrentVersion: '3.3.0',
      appTargetVersion: '3.3.0',
      appSource: 'bundled',
      appMarkdown: appMd,
      loaderPrevVersion: '4.6.3',
      loaderCurrentVersion: '4.6.4',
      loaderEmbeddedVersion: '4.6.4',
      loaderTargetVersion: '4.6.4',
      loaderSource: 'bundled',
      loaderMarkdown: loaderMd,
    });

    const { container } = render(
      <I18nProvider>
        <ChangelogModal />
      </I18nProvider>,
    );

    // Frame 0 renders only the initial batch (4 sections) immediately instead of all 25 sections
    expect(screen.getByText(/Toys 版本 24 核心优化/)).toBeInTheDocument();
    expect(screen.queryByText(/Toys 版本 1 核心优化/)).not.toBeInTheDocument();
    expect(container.querySelectorAll('.v2-cl-section')).toHaveLength(4);

    // Drain rAF hydration batches so all older sections become mounted with deferred containment
    let guard = 0;
    while (rafQueue.length > 0 && guard < 20) {
      guard += 1;
      const batch = rafQueue.splice(0, rafQueue.length);
      act(() => {
        for (const cb of batch) cb(performance.now());
      });
    }
    expect(screen.getByText(/Toys 版本 1 核心优化/)).toBeInTheDocument();
    expect(container.querySelectorAll('.v2-cl-section.is-deferred').length).toBeGreaterThan(15);

    // Switch to CesiumLoader tab -> renders latest loader releases immediately AND keeps Toys tab mounted
    fireEvent.click(screen.getByRole('tab', { name: 'CesiumLoader 加载器' }));
    expect(screen.getByText(/CesiumLoader 版本 20 核心优化/)).toBeInTheDocument();
    const panels = container.querySelectorAll('.v2-cl-scroll');
    expect(panels).toHaveLength(2);
    expect(panels[0]).toHaveAttribute('hidden');
    expect(panels[1]).not.toHaveAttribute('hidden');

    // Switch back to Toys tab -> instant toggle, Toys older sections are STILL mounted without re-hydrating
    fireEvent.click(screen.getByRole('tab', { name: 'AstralParty.Toys 工具箱' }));
    expect(panels[0]).not.toHaveAttribute('hidden');
    expect(panels[1]).toHaveAttribute('hidden');
    expect(screen.getByText(/Toys 版本 1 核心优化/)).toBeInTheDocument();

    act(() => {
      useAppStore.getState().closeChangelogModal();
    });
  });

  it('navigates between pages synchronously with zero lazy Suspense fallback', () => {
    useAppStore.setState({ currentPage: 'home' });
    const { container } = render(<App />);

    for (const page of ['mods', 'skins', 'tools', 'settings', 'workshop', 'devices'] as const) {
      act(() => {
        useAppStore.getState().navigate(page);
      });
      expect(container.querySelector('.v2-route-loader')).toBeNull();
      expect(container.querySelector(`#${page}View`)).toBeInTheDocument();
    }
  });
});
