import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import {
  ArchiveIcon,
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  DownloadIcon,
  FolderIcon,
  ImportIcon,
  InfoIcon,
  PlusIcon,
  RefreshIcon,
  RestoreIcon,
  SearchIcon,
  TrashIcon,
  UpgradeIcon,
} from '@/ui/icons';
import { fmtNum } from './replayHelpers';
import { ReplaysPerformanceTab } from './ReplaysPerformanceTab';
import { ReplaysPlayersTab } from './ReplaysPlayersTab';
import { ReplaysRelicsTab } from './ReplaysRelicsTab';
import { ReplaysShopsTab } from './ReplaysShopsTab';
import { ReplaysSummaryTab } from './ReplaysSummaryTab';
import { ReplaysTechnicalTab } from './ReplaysTechnicalTab';
import { ReplaysTimelineTab } from './ReplaysTimelineTab';
import {
  type ReplayDetailTab,
  type ReplayLibraryEntry,
  useReplaysStore,
} from './replaysStore';
import './replays.css';

type LibraryFilter = 'all' | 'game' | 'lib';
type LibrarySort = 'time' | 'size' | 'id';

const DETAIL_TABS: Array<{ id: ReplayDetailTab; key: string; fallback: string }> = [
  { id: 'summary', key: 'replay.tab_summary', fallback: '对局总览' },
  { id: 'performance', key: 'replay.tab_performance', fallback: '表现分析' },
  { id: 'players', key: 'replay.tab_players', fallback: '玩家统计' },
  { id: 'timeline', key: 'replay.tab_timeline', fallback: 'Timeline' },
  { id: 'relics', key: 'replay.tab_relics', fallback: '筹码详情' },
  { id: 'shops', key: 'replay.tab_shops', fallback: '商店记录' },
  { id: 'technical', key: 'replay.tab_technical', fallback: '技术细节' },
];

function isShown(v?: string | null): v is string {
  return Boolean(v && v !== '—');
}

export function ReplaysPage() {
  const { t, ts } = useI18n();
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const showToast = useAppStore((s) => s.showToast);

  const library = useReplaysStore((s) => s.library);
  const report = useReplaysStore((s) => s.report);
  const activeTab = useReplaysStore((s) => s.activeTab);
  const busyRowToken = useReplaysStore((s) => s.busyRowToken);

  const setActiveTab = useReplaysStore((s) => s.setActiveTab);
  const closeReport = useReplaysStore((s) => s.closeReport);
  const setBusyRowToken = useReplaysStore((s) => s.setBusyRowToken);
  const openDownloadDialog = useReplaysStore((s) => s.openDownloadDialog);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [sort, setSort] = useState<LibrarySort>('time');
  const [deleteTargetEntry, setDeleteTargetEntry] = useState<ReplayLibraryEntry | null>(null);
  const busyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!report) {
      post({ type: 'refreshReplays' });
    }
  }, [report]);

  useEffect(() => {
    return () => {
      if (busyTimerRef.current) window.clearTimeout(busyTimerRef.current);
    };
  }, []);

  const triggerRowBusy = (token: string) => {
    setBusyRowToken(token);
    if (busyTimerRef.current) window.clearTimeout(busyTimerRef.current);
    busyTimerRef.current = window.setTimeout(() => {
      setBusyRowToken(null);
    }, 15000);
  };

  useEffect(() => {
    if (!busyRowToken && busyTimerRef.current) {
      window.clearTimeout(busyTimerRef.current);
      busyTimerRef.current = null;
    }
  }, [busyRowToken]);

  const entries = library?.entries ?? [];

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = entries.filter((e) => {
      if (filter === 'game' && !e.inGame) return false;
      if (filter === 'lib' && !e.inLibrary) return false;
      if (!q) return true;
      return [e.replayId, e.mapName, e.playersText, e.heroesText, e.finishText, e.gameVersion].some(
        (v) => String(v ?? '').toLowerCase().includes(q),
      );
    });
    if (sort === 'size') {
      list.sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0));
    } else if (sort === 'id') {
      list.sort((a, b) => String(b.replayId).localeCompare(String(a.replayId)));
    } else {
      list.sort((a, b) => (b.sortTime ?? 0) - (a.sortTime ?? 0));
    }
    return list;
  }, [entries, filter, query, sort]);

  const openEntry = (entry: ReplayLibraryEntry) => {
    if (!entry.healthy) {
      showToast(entry.error || ts('该回放无法解析'));
      return;
    }
    post({ type: 'openRecentReplay', token: entry.token });
  };

  const openAddMenu = (anchor: HTMLElement) => {
    openContextMenu(anchor, [
      {
        label: ts('导入回放文件…'),
        icon: <ImportIcon />,
        onSelect: () => post({ type: 'libraryImport' }),
      },
      {
        label: ts('按回放 ID 下载…'),
        icon: <DownloadIcon />,
        onSelect: () => openDownloadDialog(),
      },
      {
        label: ts('打开任意回放文件分析…'),
        icon: <SearchIcon />,
        onSelect: () => post({ type: 'openReplay' }),
      },
      { type: 'separator' },
      {
        label: ts('刷新列表'),
        icon: <RefreshIcon />,
        onSelect: () => post({ type: 'refreshReplays' }),
      },
    ]);
  };

  const openSortMenu = (anchor: HTMLElement) => {
    const options: Array<[LibrarySort, string]> = [
      ['time', ts('按对局时间')],
      ['size', ts('按文件大小')],
      ['id', ts('按回放 ID')],
    ];
    openContextMenu(
      anchor,
      options.map(([k, label]) => ({
        label,
        icon: sort === k ? <CheckIcon /> : undefined,
        onSelect: () => setSort(k),
      })),
    );
  };

  const openEntryMenu = (anchor: HTMLElement, entry: ReplayLibraryEntry) => {
    openContextMenu(anchor, [
      {
        label: entry.healthy ? ts('查看分析') : ts('无法解析'),
        icon: <SearchIcon />,
        disabled: !entry.healthy,
        onSelect: () => openEntry(entry),
      },
      { type: 'separator' },
      {
        label: ts('删除…'),
        icon: <TrashIcon />,
        onSelect: () => setDeleteTargetEntry(entry),
      },
    ]);
  };

  if (report) {
    const frameCountText =
      report.match?.frameCount != null ? `${report.match.frameCount.toLocaleString()} ${ts('帧')}` : '';
    const fileTitle = report.file?.fileName || ts('对战回放');
    const fileMeta = [report.file?.fileSizeText, frameCountText].filter(Boolean).join(' · ');

    return (
      <div className="v2-replays-root">
        <div className="v2-detail-head">
          <div className="v2-head" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => {
                closeReport();
                post({ type: 'refreshReplays' });
              }}
            >
              <ArrowLeftIcon style={{ width: 15, height: 15 }} />
              {t('replay.back_to_list') || ts('返回回放列表')}
            </button>
            <div style={{ minWidth: 0 }}>
              <h1 style={{ fontSize: 18, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {fileTitle}
              </h1>
              {fileMeta ? (
                <div className="v2-muted" style={{ fontSize: 12 }}>
                  {fileMeta}
                </div>
              ) : null}
            </div>
            <span className="v2-top-spacer" />
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'export' })}
            >
              {ts('导出完整 JSON')}
            </button>
          </div>

          <div className="v2-tabs" role="tablist" aria-label={ts('回放分析标签')}>
            {DETAIL_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={activeTab === tab.id ? 'on' : undefined}
                onClick={() => setActiveTab(tab.id)}
              >
                {t(tab.key) || tab.fallback}
              </button>
            ))}
          </div>
        </div>

        <div className="tools-workspace">
          {activeTab === 'summary' ? <ReplaysSummaryTab report={report} /> : null}
          {activeTab === 'performance' ? <ReplaysPerformanceTab report={report} /> : null}
          {activeTab === 'players' ? <ReplaysPlayersTab report={report} /> : null}
          {activeTab === 'timeline' ? <ReplaysTimelineTab report={report} /> : null}
          {activeTab === 'relics' ? <ReplaysRelicsTab report={report} /> : null}
          {activeTab === 'shops' ? <ReplaysShopsTab report={report} /> : null}
          {activeTab === 'technical' ? <ReplaysTechnicalTab report={report} /> : null}
        </div>
      </div>
    );
  }

  // Library List Mode
  const cap = library?.capacity || 10;
  const gameCount = library?.gameCount || 0;
  const full = gameCount >= cap;
  const near = gameCount >= cap - 1;
  const takeOldest = Math.max(gameCount - cap, 0) || 3;
  const isBusy = Boolean(busyRowToken);
  const sortLabel = sort === 'size' ? ts('按文件大小') : sort === 'id' ? ts('按回放 ID') : ts('按对局时间');

  const notices = [
    ...(library?.warnings ?? []),
    library?.gameRunning ? ts('游戏正在运行：不要在游戏里正播着回放时归档或删游戏内副本') : '',
  ].filter(Boolean);

  const emptyMessage = !entries.length
    ? library?.available
      ? ts('还没有回放。在游戏「战绩」里对一局点「保存回放」，再回来刷新。')
      : ts('未检测到游戏回放目录。仍然可以用「添加回放 → 打开任意回放文件分析」。')
    : ts('没有符合条件的回放');

  return (
    <div className="v2-replays-list-scroll">
      <div className="v2-page">
        <div className="v2-head">
          <h1>{ts('回放')}</h1>
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn primary"
            onClick={(e) => openAddMenu(e.currentTarget)}
          >
            <PlusIcon style={{ width: 15, height: 15 }} />
            {ts('添加回放')}
            <ChevronDownIcon style={{ width: 14, height: 14 }} />
          </button>
        </div>

        {!library ? (
          <div className="v2-card v2-empty">{ts('正在读取回放列表…')}</div>
        ) : (
          <>
            <div className="v2-card">
              <div className="v2-row" style={{ gap: 16 }}>
                <span className="k">{ts('游戏内席位')}</span>
                <div className="v2-bar">
                  <div
                    style={{
                      width: `${Math.min(100, Math.round((gameCount / cap) * 100))}%`,
                      ...(near ? { background: 'var(--gp-gold)' } : {}),
                    }}
                  />
                </div>
                <span className={near ? '' : 'v2-muted'} style={near ? { color: 'var(--gp-gold)' } : undefined}>
                  {gameCount} / {cap}
                  {full ? ` ${ts('已满')}` : near ? ` ${ts('快满了')}` : ''}
                </span>
                <span className="v" />
                {near && !library.sameFolder && library.available ? (
                  <button
                    type="button"
                    className="v2-btn ghost"
                    disabled={isBusy}
                    onClick={() => {
                      if (isBusy) return;
                      triggerRowBusy('__archive_oldest__');
                      post({ type: 'libraryArchiveOldest', count: takeOldest });
                    }}
                  >
                    <ArchiveIcon style={{ width: 14, height: 14 }} />
                    {ts(`归档最旧 ${takeOldest} 局`)}
                  </button>
                ) : null}
              </div>

              <div className="v2-row">
                <span className="k">{ts('回放库')}</span>
                <span className="v v2-replay-lib-summary">
                  {library.libraryAvailable ? (
                    <span>
                      {fmtNum(library.libraryCount)} {ts('局')} · {library.librarySizeText || ''}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--gp-gold)' }}>{ts('回放库目录不可用')}</span>
                  )}
                  <span className="v2-tag">
                    {library.autoMaintain
                      ? `自动托管：游戏内保留 ${library.keepInGame || cap} 局`
                      : ts('自动托管未开启')}
                  </span>
                </span>
                {!library.autoMaintain && near ? (
                  <button
                    type="button"
                    className="v2-btn ghost"
                    onClick={() => {
                      const keepInGame = library.keepInGame || cap;
                      post({
                        type: 'librarySaveSettings',
                        libraryRoot: library.libraryRoot ?? null,
                        autoMaintain: true,
                        keepInGame,
                      });
                      showToast(
                        `已开启自动托管：以后每次打开都会把超出的旧回放归档进库（游戏内保留最近 ${keepInGame} 局）`,
                      );
                    }}
                  >
                    {ts('开启自动托管')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'libraryOpenFolder' })}
                >
                  <FolderIcon style={{ width: 14, height: 14 }} />
                  {ts('打开')}
                </button>
              </div>
            </div>

            {notices.map((n, idx) => (
              <div key={idx} className="v2-notice">
                <InfoIcon />
                <span>{n}</span>
              </div>
            ))}

            <div className="v2-toolbar">
              <label className="v2-search">
                <SearchIcon />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={ts('搜索回放 ID、地图、玩家、角色')}
                  aria-label={ts('搜索回放 ID、地图、玩家、角色')}
                />
              </label>
              <div className="v2-seg">
                {(
                  [
                    ['all', ts('全部')],
                    ['game', ts('游戏内')],
                    ['lib', ts('回放库')],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={filter === k ? 'on' : undefined}
                    onClick={() => setFilter(k)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="v2-btn line"
                onClick={(e) => openSortMenu(e.currentTarget)}
              >
                {sortLabel}
                <ChevronDownIcon style={{ width: 14, height: 14 }} />
              </button>
            </div>

            <div className="v2-replay-list">
              {filteredEntries.length ? (
                filteredEntries.map((entry) => {
                  const title = isShown(entry.mapName) ? entry.mapName : `回放 #${entry.replayId}`;
                  const players = isShown(entry.playersText) ? entry.playersText.split(' · ') : [];
                  const heroes = isShown(entry.heroesText) ? entry.heroesText.split(' · ') : [];
                  const upgradeTooltip = !entry.healthy
                    ? entry.error || ts('无法解析，不能升级')
                    : !library.upgradeTargetVersion
                      ? ts('本工具没有可用的版本配置')
                      : entry.isCurrentVersion
                        ? ts('已是当前支持版本')
                        : entry.isNewerVersion
                          ? `版本高于本工具支持的 ${library.upgradeTargetVersion}`
                          : !isShown(entry.gameVersion)
                            ? ts('文件里没有版本标记')
                            : `升级到本工具支持的 ${library.upgradeTargetVersion}`;

                  return (
                    <div
                      key={entry.token}
                      className={`v2-card v2-replay${entry.healthy ? '' : ' bad'}`}
                      onClick={() => openEntry(entry)}
                    >
                      <div className="v2-map">
                        {entry.healthy && isShown(entry.mapName) ? entry.mapName.slice(0, 1) : '?'}
                      </div>
                      <div className="body">
                        <div className="title">
                          <span>{title}</span>
                          {entry.inGame ? <span className="v2-tag">{t('replay.badge_game') || '游戏内'}</span> : null}
                          {entry.inLibrary ? <span className="v2-tag">{t('replay.badge_library') || '回放库'}</span> : null}
                          {!entry.healthy ? (
                            <span className="v2-badge warn" title={entry.error || ''}>
                              {t('replay.badge_unparseable') || '无法解析'}
                            </span>
                          ) : entry.canUpgrade ? (
                            <span
                              className="v2-badge off"
                              title={`可升级到 ${library.upgradeTargetVersion || ''}`}
                            >
                              旧版本 {entry.gameVersion}
                            </span>
                          ) : null}
                        </div>

                        <div className="meta">
                          {entry.healthy ? (
                            [
                              isShown(entry.finishText) ? entry.finishText : '',
                              isShown(entry.durationText) ? entry.durationText : '',
                              entry.roundCount ? `${entry.roundCount} 回合` : '',
                              `ID ${entry.replayId}`,
                              entry.sizeText || '',
                            ]
                              .filter(Boolean)
                              .map((part, idx) => <span key={idx}>{part}</span>)
                          ) : (
                            <>
                              <span>{entry.error || ts('解析不出结算帧，可能已损坏或版本不兼容')}</span>
                              <span>ID {entry.replayId}</span>
                              <span>{entry.sizeText || ''}</span>
                            </>
                          )}
                        </div>

                        {players.length ? (
                          <div className="players">
                            {players.map((p, idx) => (
                              <span
                                key={`${p}-${idx}`}
                                className={`v2-player${p === entry.winnerText ? ' winner' : ''}`}
                                title={p === entry.winnerText ? ts('获胜方') : undefined}
                              >
                                {p}
                                {heroes[idx] ? <small>{heroes[idx]}</small> : null}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>

                      <div className="v2-replay-acts" onClick={(e) => e.stopPropagation()}>
                        {entry.canUpgrade ? (
                          <button
                            type="button"
                            className="v2-btn line"
                            disabled={isBusy}
                            title={upgradeTooltip}
                            onClick={() => {
                              if (isBusy) return;
                              triggerRowBusy(entry.token);
                              post({ type: 'libraryUpgrade', ids: [entry.replayId] });
                            }}
                          >
                            <UpgradeIcon />
                            {t('replay.action_upgrade') || ts('升级')}
                          </button>
                        ) : null}
                        {entry.inGame ? (
                          <button
                            type="button"
                            className="v2-btn line"
                            disabled={isBusy}
                            onClick={() => {
                              if (isBusy) return;
                              triggerRowBusy(entry.token);
                              post({ type: 'libraryArchive', ids: [entry.replayId] });
                            }}
                          >
                            <ArchiveIcon />
                            {t('replay.action_archive') || ts('归档')}
                          </button>
                        ) : null}
                        {entry.inLibrary ? (
                          <button
                            type="button"
                            className="v2-btn line"
                            disabled={isBusy}
                            onClick={() => {
                              if (isBusy) return;
                              triggerRowBusy(entry.token);
                              post({ type: 'libraryRestore', ids: [entry.replayId] });
                            }}
                          >
                            <RestoreIcon />
                            {t('replay.action_restore') || ts('放回游戏')}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="v2-icon-btn"
                          title={ts('更多')}
                          aria-label={ts('更多')}
                          onClick={(e) => openEntryMenu(e.currentTarget, entry)}
                        >
                          ···
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="v2-card v2-empty">{emptyMessage}</div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Multi-target Delete Dialog */}
      <Dialog
        open={Boolean(deleteTargetEntry)}
        onClose={() => setDeleteTargetEntry(null)}
        closedby="any"
        size="narrow"
        label={deleteTargetEntry ? `删除回放 #${deleteTargetEntry.replayId}` : ts('删除回放')}
      >
        <div className="v2-modal-head">
          <b>{deleteTargetEntry ? `删除回放 #${deleteTargetEntry.replayId}` : ts('删除回放')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => setDeleteTargetEntry(null)}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        {deleteTargetEntry ? (
          <div>
            <p className="v2-muted" style={{ margin: '12px 18px 4px', fontSize: 13 }}>
              {[deleteTargetEntry.finishText, deleteTargetEntry.mapName].filter(isShown).join(' · ')}{' '}
              选择删哪一边：
            </p>
            <div style={{ padding: '4px 0 8px' }}>
              {deleteTargetEntry.inGame ? (
                <div className="v2-row">
                  <span className="v">
                    {ts('只删游戏内副本')}
                    <br />
                    <span className="v2-muted">{ts('腾出席位；库里的副本还在（如果有的话）')}</span>
                  </span>
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() => {
                      const id = deleteTargetEntry.replayId;
                      setDeleteTargetEntry(null);
                      post({ type: 'libraryDelete', ids: [id], target: 'game' });
                    }}
                  >
                    <TrashIcon style={{ width: 14, height: 14 }} />
                    {ts('删除')}
                  </button>
                </div>
              ) : null}
              {deleteTargetEntry.inLibrary ? (
                <div className="v2-row">
                  <span className="v">
                    {ts('只删回放库副本')}
                    <br />
                    <span className="v2-muted">{ts('放进回收站；游戏里的还在（如果有的话）')}</span>
                  </span>
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() => {
                      const id = deleteTargetEntry.replayId;
                      setDeleteTargetEntry(null);
                      post({ type: 'libraryDelete', ids: [id], target: 'library' });
                    }}
                  >
                    <TrashIcon style={{ width: 14, height: 14 }} />
                    {ts('删除')}
                  </button>
                </div>
              ) : null}
              {deleteTargetEntry.inGame && deleteTargetEntry.inLibrary ? (
                <div className="v2-row">
                  <span className="v">
                    {ts('两边都删')}
                    <br />
                    <span className="v2-muted">{ts('优先放进 Windows 回收站')}</span>
                  </span>
                  <button
                    type="button"
                    className="v2-btn danger"
                    onClick={() => {
                      const id = deleteTargetEntry.replayId;
                      setDeleteTargetEntry(null);
                      post({ type: 'libraryDelete', ids: [id], target: 'both' });
                    }}
                  >
                    <TrashIcon style={{ width: 14, height: 14 }} />
                    {ts('删除')}
                  </button>
                </div>
              ) : null}
            </div>
            <div className="v2-modal-foot">
              <span className="v2-muted" style={{ fontSize: 12 }}>
                {ts('删除会优先进回收站')}
              </span>
              <span className="v2-top-spacer" />
              <button type="button" className="v2-btn ghost" onClick={() => setDeleteTargetEntry(null)}>
                {ts('取消')}
              </button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
