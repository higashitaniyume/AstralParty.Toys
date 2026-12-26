import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import {
  CloseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  RefreshIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import { ArrowUpIcon, EyeIcon, FileIcon, FolderPlusIcon, PencilIcon } from './devicesIcons';
import { useDevicesStore, type MobileFileEntryDto, type MobileTargetDto } from './devicesStore';
import styles from './DevicesFiles.module.css';
import sharedStyles from './DevicesPage.module.css';

const ROW_HEIGHT = 38;
const VIEWPORT_HEIGHT = 400;
const OVERSCAN = 6;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function parentPathOf(path: string): string {
  const normalized = path.replace(/^\/+|\/+$/g, '');
  if (!normalized) return '';
  const idx = normalized.lastIndexOf('/');
  return idx > 0 ? normalized.slice(0, idx) : '';
}

export function DeviceFilesTab({
  target,
  busy,
}: {
  target: MobileTargetDto;
  busy: boolean;
}) {
  const { ts } = useI18n();
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const filesTargetId = useDevicesStore((s) => s.filesTargetId);
  const filesRootLabel = useDevicesStore((s) => s.filesRootLabel);
  const filesPath = useDevicesStore((s) => s.filesPath);
  const filesEntries = useDevicesStore((s) => s.filesEntries);
  const filesError = useDevicesStore((s) => s.filesError);
  const filesShowHidden = useDevicesStore((s) => s.filesShowHidden);
  const filesSortBy = useDevicesStore((s) => s.filesSortBy);
  const filesSortDir = useDevicesStore((s) => s.filesSortDir);
  const filesSelectedPath = useDevicesStore((s) => s.filesSelectedPath);
  const filesRenamingPath = useDevicesStore((s) => s.filesRenamingPath);
  const filesMkdirOpen = useDevicesStore((s) => s.filesMkdirOpen);
  const filesPreview = useDevicesStore((s) => s.filesPreview);

  const setFilesShowHidden = useDevicesStore((s) => s.setFilesShowHidden);
  const setFilesSort = useDevicesStore((s) => s.setFilesSort);
  const setFilesSelectedPath = useDevicesStore((s) => s.setFilesSelectedPath);
  const setFilesRenamingPath = useDevicesStore((s) => s.setFilesRenamingPath);
  const setFilesMkdirOpen = useDevicesStore((s) => s.setFilesMkdirOpen);
  const closeFilesPreview = useDevicesStore((s) => s.closeFilesPreview);
  const setBusyLabel = useDevicesStore((s) => s.setBusyLabel);

  const [scrollTop, setScrollTop] = useState(0);
  const [renameDraft, setRenameDraft] = useState('');
  const [mkdirName, setMkdirName] = useState('');
  const tbodyRef = useRef<HTMLDivElement>(null);
  const renameCommittedRef = useRef(false);
  const mkdirTitleId = useId();
  const previewTitleId = useId();

  const shortcuts = useMemo(() => {
    const isAndroid = target.kind !== 'ios';
    const rootLabel = filesRootLabel || (isAndroid ? ts('应用数据根目录') : ts('Documents 根目录'));
    // AndroidChannel.BuildRoot 已经指向 /sdcard/Android/data/<pkg>/files/，不能再叠一层 files/
    const prefix = 'CesiumLoader';
    return [
      { label: rootLabel, path: '' },
      { label: 'CesiumLoader', path: prefix },
      { label: 'mods', path: `${prefix}/mods` },
      { label: 'disabled_mods', path: `${prefix}/disabled_mods` },
      { label: 'skins', path: `${prefix}/skins` },
      { label: 'logs', path: `${prefix}/logs` },
    ];
  }, [target.kind, filesRootLabel, ts]);

  const listPath = (path: string, showHidden = filesShowHidden) => {
    if (!target.online) return;
    setBusyLabel(ts('正在读取设备目录'));
    post({
      type: 'deviceFilesList',
      targetId: target.id,
      path,
      showHidden,
    });
  };

  useEffect(() => {
    if (target.online && filesTargetId !== target.id) {
      listPath('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.id, target.online]);

  const sortedEntries = useMemo(() => {
    const list = [...filesEntries];
    const dirMul = filesSortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      if (filesSortBy === 'size') return (a.size - b.size) * dirMul;
      if (filesSortBy === 'modified') return (a.modified || '').localeCompare(b.modified || '') * dirMul;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) * dirMul;
    });
    return list;
  }, [filesEntries, filesSortBy, filesSortDir]);

  const selectedEntry = useMemo(
    () => sortedEntries.find((e) => e.path === filesSelectedPath) ?? null,
    [sortedEntries, filesSelectedPath],
  );

  useEffect(() => {
    if (tbodyRef.current) {
      tbodyRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [filesPath, filesTargetId]);

  const breadcrumbs = useMemo(() => {
    const clean = filesPath.replace(/^\/+|\/+$/g, '');
    if (!clean) return [] as Array<{ label: string; path: string }>;
    const parts = clean.split('/');
    return parts.map((part, idx) => ({
      label: part,
      path: parts.slice(0, idx + 1).join('/'),
    }));
  }, [filesPath]);

  const totalHeight = sortedEntries.length * ROW_HEIGHT;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT) + OVERSCAN * 2;
  const endIdx = Math.min(sortedEntries.length, startIdx + visibleCount);
  const visibleEntries = sortedEntries.slice(startIdx, endIdx);
  const topSpacer = startIdx * ROW_HEIGHT;
  const bottomSpacer = Math.max(0, (sortedEntries.length - endIdx) * ROW_HEIGHT);

  const openEntry = (entry: MobileFileEntryDto) => {
    if (entry.isDir) {
      listPath(entry.path);
    } else {
      setBusyLabel(`${ts('读取文件预览')}: ${entry.name}`);
      post({ type: 'deviceFilePreview', targetId: target.id, path: entry.path });
    }
  };

  const startRename = (entry: MobileFileEntryDto) => {
    renameCommittedRef.current = false;
    setRenameDraft(entry.name);
    setFilesRenamingPath(entry.path);
  };

  const commitRename = (entry: MobileFileEntryDto) => {
    if (renameCommittedRef.current) return;
    renameCommittedRef.current = true;
    const trimmed = renameDraft.trim();
    setFilesRenamingPath(null);
    if (!trimmed || trimmed === entry.name) return;
    setBusyLabel(`${ts('重命名')}: ${entry.name}`);
    post({
      type: 'deviceFileRename',
      targetId: target.id,
      path: entry.path,
      newName: trimmed,
      basePath: filesPath,
      showHidden: filesShowHidden,
    });
  };

  const requestDelete = (entry: MobileFileEntryDto) => {
    openConfirmDelete({
      title: entry.isDir ? '确认删除文件夹' : '确认删除文件',
      lines: [
        `${entry.isDir ? ts('将从设备删除文件夹') : ts('将从设备删除文件')}：${entry.name}`,
        entry.isDir ? ts('目录内所有文件也将被删除且不可恢复。') : ts('此操作不可恢复。'),
      ],
      okLabel: '删除',
      onConfirm: () => {
        setBusyLabel(`${ts('删除')}: ${entry.name}`);
        post({
          type: 'deviceFileDelete',
          targetId: target.id,
          path: entry.path,
          basePath: filesPath,
          showHidden: filesShowHidden,
        });
      },
    });
  };

  const handleTableKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (filesRenamingPath) return;
    if (!target.online) return;

    if (e.key === 'Backspace') {
      if (filesPath) {
        e.preventDefault();
        listPath(parentPathOf(filesPath));
      }
      return;
    }

    if (sortedEntries.length === 0) return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = sortedEntries.findIndex((x) => x.path === filesSelectedPath);
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(sortedEntries.length - 1, idx + 1)
          : Math.max(0, idx <= 0 ? 0 : idx - 1);
      const nextEntry = sortedEntries[nextIdx];
      if (nextEntry) {
        setFilesSelectedPath(nextEntry.path);
        const container = tbodyRef.current;
        if (container) {
          const itemTop = nextIdx * ROW_HEIGHT;
          const itemBottom = itemTop + ROW_HEIGHT;
          if (itemTop < container.scrollTop) {
            container.scrollTop = itemTop;
          } else if (itemBottom > container.scrollTop + container.clientHeight) {
            container.scrollTop = itemBottom - container.clientHeight;
          }
        }
      }
      return;
    }

    if (!selectedEntry) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      openEntry(selectedEntry);
    } else if (e.key === 'F2') {
      e.preventDefault();
      startRename(selectedEntry);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      requestDelete(selectedEntry);
    }
  };

  const sortArrow = (col: 'name' | 'size' | 'modified') => {
    if (filesSortBy !== col) return '';
    return filesSortDir === 'asc' ? ' ▲' : ' ▼';
  };

  return (
    <div className={`v2-card ${sharedStyles.dvCard}`}>
      <div className={styles.dvFileNav}>
        <div className={styles.dvFileNavBtns}>
          <button
            type="button"
            className="v2-btn line sm"
            disabled={!target.online || busy || !filesPath}
            title={ts('上一级')}
            onClick={() => listPath(parentPathOf(filesPath))}
          >
            <ArrowUpIcon />
            <span>{ts('上级')}</span>
          </button>
          <button
            type="button"
            className="v2-btn line sm"
            disabled={!target.online || busy}
            title={ts('刷新目录')}
            onClick={() => listPath(filesPath)}
          >
            <RefreshIcon />
            <span>{ts('刷新')}</span>
          </button>
        </div>

        <nav className={styles.dvFileCrumbs} aria-label={ts('目录路径')}>
          <button
            type="button"
            className={`${styles.dvFileCrumb}${!filesPath ? ` ${styles.isCur}` : ''}`}
            disabled={!target.online || busy}
            onClick={() => listPath('')}
          >
            {filesRootLabel || ts('根目录')}
          </button>
          {breadcrumbs.map((crumb, idx) => (
            <span key={crumb.path} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              <span className={styles.dvFileSep}>/</span>
              <button
                type="button"
                className={`${styles.dvFileCrumb}${idx === breadcrumbs.length - 1 ? ` ${styles.isCur}` : ''}`}
                disabled={!target.online || busy}
                onClick={() => listPath(crumb.path)}
              >
                {crumb.label}
              </button>
            </span>
          ))}
        </nav>

        <label className={styles.dvFileHiddenToggle}>
          <input
            type="checkbox"
            checked={filesShowHidden}
            onChange={(e) => {
              const checked = e.target.checked;
              setFilesShowHidden(checked);
              if (target.online) listPath(filesPath, checked);
            }}
          />
          <span>{ts('显示隐藏文件')}</span>
        </label>
      </div>

      <div className={styles.dvFileShortcuts}>
        {shortcuts.map((sc) => (
          <button
            key={sc.path || '__root__'}
            type="button"
            className={`${styles.dvFileChip}${filesPath === sc.path ? ` ${styles.isCur}` : ''}`}
            disabled={!target.online || busy}
            onClick={() => listPath(sc.path)}
          >
            {sc.label}
          </button>
        ))}
      </div>

      <div className={styles.dvFileActions}>
        <button
          type="button"
          className="v2-btn line sm"
          disabled={!target.online || busy}
          onClick={() => {
            setBusyLabel(ts('上传文件到设备'));
            post({
              type: 'deviceFileUpload',
              targetId: target.id,
              basePath: filesPath,
              showHidden: filesShowHidden,
            });
          }}
        >
          <UploadIcon />
          <span>{ts('上传文件…')}</span>
        </button>
        <button
          type="button"
          className="v2-btn line sm"
          disabled={!target.online || busy}
          onClick={() => {
            setMkdirName('');
            setFilesMkdirOpen(true);
          }}
        >
          <FolderPlusIcon />
          <span>{ts('新建文件夹')}</span>
        </button>

        <span className={styles.dvActionsSep} aria-hidden="true" />

        <button
          type="button"
          className="v2-btn line sm"
          disabled={!target.online || busy || !selectedEntry}
          onClick={() => {
            if (!selectedEntry) return;
            setBusyLabel(`${ts('下载')}: ${selectedEntry.name}`);
            post({
              type: 'deviceFileDownload',
              targetId: target.id,
              path: selectedEntry.path,
              isDir: selectedEntry.isDir,
            });
          }}
        >
          <DownloadIcon />
          <span>{ts('下载')}</span>
        </button>
        <button
          type="button"
          className="v2-btn line sm"
          disabled={!target.online || busy || !selectedEntry || selectedEntry.isDir}
          onClick={() => selectedEntry && !selectedEntry.isDir && openEntry(selectedEntry)}
        >
          <EyeIcon />
          <span>{ts('预览')}</span>
        </button>
        <button
          type="button"
          className="v2-btn line sm"
          disabled={!target.online || busy || !selectedEntry || selectedEntry.isDir}
          onClick={() => {
            if (!selectedEntry || selectedEntry.isDir) return;
            setBusyLabel(`${ts('用本地程序打开')}: ${selectedEntry.name}`);
            post({ type: 'deviceFileOpen', targetId: target.id, path: selectedEntry.path });
          }}
        >
          <ExternalLinkIcon />
          <span>{ts('本地打开')}</span>
        </button>
        <button
          type="button"
          className="v2-btn line sm"
          disabled={!target.online || busy || !selectedEntry}
          onClick={() => selectedEntry && startRename(selectedEntry)}
        >
          <PencilIcon />
          <span>{ts('重命名')}</span>
        </button>
        <button
          type="button"
          className={`v2-btn ghost sm ${sharedStyles.dvDangerBtn}`}
          disabled={!target.online || busy || !selectedEntry}
          onClick={() => selectedEntry && requestDelete(selectedEntry)}
        >
          <TrashIcon />
          <span>{ts('删除')}</span>
        </button>

        <span className="v2-top-spacer" />
        <span className={`${sharedStyles.dvPill} ${styles.dvFileCount}`}>
          {sortedEntries.length} {ts('项')}
        </span>
      </div>

      {!target.online ? (
        <div className={`${sharedStyles.dvAlert} warn`}>
          <span>{ts('设备当前离线，连接后可浏览和传输设备容器文件。')}</span>
        </div>
      ) : null}

      {filesError ? (
        <div className={`${sharedStyles.dvAlert} bad`}>
          <span>{filesError}</span>
        </div>
      ) : null}

      <div
        className={styles.dvFileTable}
        tabIndex={0}
        onKeyDown={handleTableKeyDown}
        aria-label={ts('设备文件列表')}
      >
        <div className={styles.dvFileThead} role="row">
          <button
            type="button"
            className={styles.dvFileTh}
            onClick={() => setFilesSort('name')}
          >
            {ts('名称')}
            {sortArrow('name')}
          </button>
          <button
            type="button"
            className={`${styles.dvFileTh} ${styles.dvFileColSize}`}
            onClick={() => setFilesSort('size')}
          >
            {ts('大小')}
            {sortArrow('size')}
          </button>
          <button
            type="button"
            className={`${styles.dvFileTh} ${styles.dvFileColTime}`}
            onClick={() => setFilesSort('modified')}
          >
            {ts('修改时间')}
            {sortArrow('modified')}
          </button>
        </div>

        <div
          ref={tbodyRef}
          className={styles.dvFileTbody}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        >
          {sortedEntries.length === 0 ? (
            <p className={sharedStyles.dvMuted} style={{ padding: '20px 14px' }}>
              {target.online ? ts('当前目录为空，或尚未读取。') : ts('设备离线')}
            </p>
          ) : (
            <div style={{ minHeight: totalHeight }}>
              {topSpacer > 0 ? <div className={styles.dvFileSpacer} style={{ height: topSpacer }} /> : null}
              {visibleEntries.map((entry) => {
                const isSelected = entry.path === filesSelectedPath;
                const isRenaming = entry.path === filesRenamingPath;
                return (
                  <div
                    key={entry.path}
                    role="row"
                    aria-selected={isSelected}
                    data-dev-file-dir={entry.isDir ? '1' : '0'}
                    className={`${sharedStyles.dvFileRow}${isSelected ? ` ${sharedStyles.isSelected}` : ''}`}
                    onClick={() => setFilesSelectedPath(entry.path)}
                    onDoubleClick={() => openEntry(entry)}
                  >
                    <div className={sharedStyles.dvFileName}>
                      {entry.isDir ? <FolderIcon className={sharedStyles.dvIco} /> : <FileIcon className={sharedStyles.dvIco} />}
                      {isRenaming ? (
                        <input
                          type="text"
                          className={styles.dvFileRenameInput}
                          value={renameDraft}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(entry)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitRename(entry);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              renameCommittedRef.current = true;
                              setFilesRenamingPath(null);
                            }
                          }}
                        />
                      ) : (
                        <span title={entry.path}>{entry.name}</span>
                      )}
                    </div>
                    <span className={styles.dvFileColSize}>
                      {entry.isDir ? '—' : formatBytes(entry.size)}
                    </span>
                    <span className={styles.dvFileColTime}>{entry.modified || '—'}</span>
                  </div>
                );
              })}
              {bottomSpacer > 0 ? <div className={styles.dvFileSpacer} style={{ height: bottomSpacer }} /> : null}
            </div>
          )}
        </div>
      </div>

      <div className={styles.dvFileTip}>
        {ts('提示：双击目录进入、双击文件预览；选中项支持 Enter 打开、F2 重命名、Delete 删除、Backspace 返回上级。')}
      </div>

      <Dialog
        open={filesMkdirOpen}
        onClose={() => setFilesMkdirOpen(false)}
        size="narrow"
        labelledBy={mkdirTitleId}
      >
        <form
          className={styles.dvPromptForm}
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = mkdirName.trim();
            if (!trimmed) return;
            setFilesMkdirOpen(false);
            setBusyLabel(`${ts('新建文件夹')}: ${trimmed}`);
            post({
              type: 'deviceFileMkdir',
              targetId: target.id,
              basePath: filesPath,
              name: trimmed,
              showHidden: filesShowHidden,
            });
          }}
        >
          <div className="v2-modal-head">
            <h2 id={mkdirTitleId}>{ts('新建文件夹')}</h2>
            <button
              type="button"
              className="v2-btn icon ghost sm"
              aria-label={ts('关闭')}
              onClick={() => setFilesMkdirOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <label className={sharedStyles.dvManualField}>
            <span className={sharedStyles.dvManualLabel}>{ts('文件夹名称')}</span>
            <input
              type="text"
              className={`v2-input ${sharedStyles.dvInput}`}
              value={mkdirName}
              placeholder={ts('输入新文件夹名称')}
              autoFocus
              onChange={(e) => setMkdirName(e.target.value)}
            />
          </label>
          <div className="v2-modal-foot">
            <button type="button" className="v2-btn ghost" onClick={() => setFilesMkdirOpen(false)}>
              {ts('取消')}
            </button>
            <button type="submit" className="v2-btn primary" disabled={!mkdirName.trim()}>
              {ts('创建')}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(filesPreview)}
        onClose={closeFilesPreview}
        size="wide"
        labelledBy={previewTitleId}
      >
        {filesPreview ? (
          <>
            <div className="v2-modal-head">
              <h2 id={previewTitleId}>{filesPreview.name || filesPreview.path}</h2>
              <button
                type="button"
                className="v2-btn icon ghost sm"
                aria-label={ts('关闭')}
                onClick={closeFilesPreview}
              >
                <CloseIcon />
              </button>
            </div>
            <div className="v2-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className={sharedStyles.dvKvList}>
                <span className={sharedStyles.dvKvK}>{ts('路径')}</span>
                <span className={`${sharedStyles.dvKvV} mono`}>{filesPreview.path}</span>
                <span className={sharedStyles.dvKvK}>{ts('大小')}</span>
                <span className={sharedStyles.dvKvV}>{formatBytes(filesPreview.size)}</span>
              </div>
              {filesPreview.error ? (
                <div className={`${sharedStyles.dvAlert} bad`}>{filesPreview.error}</div>
              ) : filesPreview.binary ? (
                <div className={`${sharedStyles.dvAlert} warn`}>
                  {ts('该文件为二进制文件，暂不支持文本预览，请点击「本地打开」或「下载」查看。')}
                </div>
              ) : (
                <>
                  {filesPreview.truncated ? (
                    <div className={`${sharedStyles.dvAlert} warn`}>{ts('文件内容较长，已截断显示前部分内容。')}</div>
                  ) : null}
                  <pre className={sharedStyles.dvFilePre}>{filesPreview.text ?? ''}</pre>
                </>
              )}
            </div>
            <div className="v2-modal-foot">
              <button
                type="button"
                className="v2-btn line"
                onClick={() => {
                  setBusyLabel(`${ts('本地打开')}: ${filesPreview.name}`);
                  post({
                    type: 'deviceFileOpen',
                    targetId: target.id,
                    path: filesPreview.path,
                  });
                }}
              >
                <ExternalLinkIcon />
                <span>{ts('本地打开')}</span>
              </button>
              <button type="button" className="v2-btn primary" onClick={closeFilesPreview}>
                {ts('关闭')}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>
    </div>
  );
}
