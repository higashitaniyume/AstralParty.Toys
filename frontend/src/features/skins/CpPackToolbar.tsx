import { useId, useState } from 'react';
import { post } from '@/bridge/host';
import { Dialog } from '@/ui/Dialog';
import { DownloadIcon, FolderIcon, PlusIcon, UploadIcon } from '@/ui/icons';
import type { CpPackSummary } from './cpTypes';
import { useSkinsStore } from './skinsStore';

export function CpPackCreateModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [author, setAuthor] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [description, setDescription] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeId = id.trim() || `MyPack.${Date.now().toString(36)}`;
    post({
      type: 'cpCreatePack',
      id: safeId,
      name: name.trim() || safeId,
      author: author.trim(),
      version: version.trim() || '1.0.0',
      description: description.trim(),
    });
    setId('');
    setName('');
    setAuthor('');
    setVersion('1.0.0');
    setDescription('');
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} size="narrow">
      <div className="v2-modal-head">
        <h2 id={titleId} style={{ margin: 0, fontSize: 16 }}>
          新建 Content Patcher 内容包
        </h2>
      </div>
      <form onSubmit={handleSubmit} className="cp-modal-form">
        <div className="v2-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="cp-field">
            <span>内容包 ID（英文/数字/点/短横线）</span>
            <input
              type="text"
              className="v2-input"
              placeholder="例如 MyName.HeroSkin"
              value={id}
              onChange={(e) => setId(e.target.value)}
              pattern="^[A-Za-z0-9._-]{1,120}$"
              required
              autoFocus
            />
          </label>
          <label className="cp-field">
            <span>显示名称</span>
            <input
              type="text"
              className="v2-input"
              placeholder="我的自定义皮肤包"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 10 }}>
            <label className="cp-field">
              <span>作者</span>
              <input
                type="text"
                className="v2-input"
                placeholder="可选"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
            </label>
            <label className="cp-field">
              <span>版本</span>
              <input
                type="text"
                className="v2-input"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
              />
            </label>
          </div>
          <label className="cp-field">
            <span>简介</span>
            <textarea
              className="v2-input"
              rows={2}
              style={{ height: 'auto', padding: '8px 10px', resize: 'vertical' }}
              placeholder="包含卡面 / 角色 / 音效说明…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </div>
        <div className="v2-modal-foot">
          <button type="button" className="v2-btn ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="v2-btn primary">
            创建内容包
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function CpPackToolbar({
  extraActions,
}: {
  extraActions?: React.ReactNode;
}) {
  const packs = useSkinsStore((s) => s.cpPacks);
  const selectedId = useSkinsStore((s) => s.cpSelectedPackId);
  const setSelectedId = useSkinsStore((s) => s.setCpSelectedPackId);
  const [createOpen, setCreateOpen] = useState(false);

  const activePack: CpPackSummary | undefined = packs.find((p) => p.id === selectedId) || packs[0];

  return (
    <>
      <div className="v2-card cp-pack-bar">
        <div className="cp-pack-bar-left">
          <label className="cp-pack-select-wrap">
            <span className="v2-muted" style={{ fontSize: 12 }}>
              当前编辑内容包
            </span>
            <select
              className="v2-select"
              value={activePack?.id || ''}
              onChange={(e) => setSelectedId(e.target.value)}
              aria-label="当前编辑内容包"
            >
              {packs.length === 0 ? (
                <option value="">暂无内容包，请先新建或导入…</option>
              ) : (
                packs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name || p.id} ({p.id}) · {p.enabled ? '已启用' : '已停用'}
                  </option>
                ))
              )}
            </select>
          </label>

          {activePack ? (
            <button
              type="button"
              className={`v2-btn ${activePack.enabled ? 'line' : 'ghost'}`}
              onClick={() =>
                post({ type: 'cpSetPackEnabled', packId: activePack.id, enabled: !activePack.enabled })
              }
            >
              {activePack.enabled ? '已启用' : '已停用'}
            </button>
          ) : null}
        </div>

        <div className="cp-pack-bar-actions">
          <button type="button" className="v2-btn primary" onClick={() => setCreateOpen(true)}>
            <PlusIcon /> 新建包
          </button>
          <button type="button" className="v2-btn line" onClick={() => post({ type: 'cpImportZip' })}>
            <UploadIcon /> 导入 ZIP
          </button>
          {activePack ? (
            <>
              <button
                type="button"
                className="v2-btn line"
                onClick={() => post({ type: 'cpExportZip', packId: activePack.id })}
              >
                <DownloadIcon /> 导出 ZIP
              </button>
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => post({ type: 'cpOpenPackFolder', packId: activePack.id })}
              >
                <FolderIcon /> 目录
              </button>
            </>
          ) : null}
          {extraActions}
        </div>
      </div>

      <CpPackCreateModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </>
  );
}
