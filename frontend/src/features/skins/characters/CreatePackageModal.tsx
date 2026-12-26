import { useEffect, useState, type FormEvent } from 'react';
import { post } from '@/bridge/host';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon } from '@/ui/icons';
import {
  useSkinsStore,
  type CharacterSchemeData,
  type CharacterSchemeProfile,
} from '../skinsStore';
import { f } from './characterHelpers';

export function CreatePackageModal({
  modal,
  heroes,
  targets,
  templateCache,
  schemes,
  onClose,
}: {
  modal: ReturnType<typeof useSkinsStore.getState>['charCreateModal'];
  heroes: Array<{ id: number; name: string }>;
  targets: Array<Record<string, unknown>>;
  templateCache: string;
  schemes: CharacterSchemeProfile[];
  onClose: () => void;
}) {
  const registerAwaitingPackage = useSkinsStore((s) => s.registerAwaitingPackage);
  const templateStatus = useSkinsStore((s) => s.charTemplateStatus);

  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [heroId, setHeroId] = useState(0);
  const [skinItemId, setSkinItemId] = useState(0);
  const [fromGame, setFromGame] = useState(true);
  const [sourceId, setSourceId] = useState(0);
  const [cache, setCache] = useState('');

  useEffect(() => {
    if (!modal) return;
    const h = modal.heroId || heroes[0]?.id || 0;
    const scheme = modal.creatingContext
      ? schemes.find((s) => f<string>(s, 'id') === modal.creatingContext?.schemeId)
      : undefined;
    const hName = heroes.find((x) => x.id === h)?.name || `角色 ${h}`;
    const schemeTitle = f<string>(f<CharacterSchemeData>(scheme, 'scheme'), 'name') || '';

    setHeroId(h);
    setSkinItemId(modal.skinItemId || 0);
    setId(
      modal.creatingContext
        ? `${modal.creatingContext.schemeId.slice(0, 35)}-hero-${h}-${Date.now().toString(36)}`
        : `skin-${crypto.randomUUID()}`,
    );
    setName(schemeTitle ? `${hName} · ${schemeTitle}` : `${hName}的皮肤`);
    setFromGame(modal.creatingContext ? modal.officialSourceId === 0 : true);
    setCache(templateCache);

    const hTargets = targets.filter((t) => f<number>(t, 'heroId') === h);
    const preferred =
      modal.officialSourceId ||
      modal.skinItemId ||
      f<number>(
        hTargets.find((t) => f<number>(t, 'itemId') === 100000000 + h * 1000 + 1) || hTargets[0],
        'itemId',
      ) ||
      0;
    setSourceId(preferred);
  }, [modal, heroes, targets, schemes, templateCache]);

  const heroTargets = targets.filter((t) => f<number>(t, 'heroId') === heroId);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!modal) return;
    if (modal.creatingContext) {
      registerAwaitingPackage(id, modal.creatingContext);
    }
    useSkinsStore.setState({ charPendingPkgId: id });
    post({
      type: 'characterSkinsCreate',
      id,
      name,
      heroId,
      skinItemId,
      fromGame,
      sourceSkinItemId: fromGame ? sourceId : 0,
      cache,
      ...(modal.creatingContext || {}),
    });
    onClose();
  };

  return (
    <Dialog open={Boolean(modal?.open)} onClose={onClose} label="新建自定义皮肤包">
      <form onSubmit={handleSubmit}>
        <div className="v2-modal-head">
          <b>新建自定义皮肤包</b>
          <button type="button" className="v2-icon-btn" onClick={onClose} aria-label="关闭">
            <CloseIcon />
          </button>
        </div>
        <div style={{ padding: '16px 18px' }}>
          <div className="v2-field">
            <label htmlFor="charCreateName">显示名称</label>
            <input
              id="charCreateName"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="v2-field">
            <label htmlFor="charCreateHero">目标角色</label>
            <select
              id="charCreateHero"
              className="v2-select"
              disabled={Boolean(modal?.creatingContext)}
              value={heroId}
              onChange={(e) => {
                const nh = Number(e.target.value);
                setHeroId(nh);
                const nt = targets.filter((t) => f<number>(t, 'heroId') === nh);
                const defSrc =
                  f<number>(
                    nt.find((t) => f<number>(t, 'itemId') === 100000000 + nh * 1000 + 1) || nt[0],
                    'itemId',
                  ) || 0;
                setSourceId(defSrc);
              }}
            >
              {heroes.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} ({h.id})
                </option>
              ))}
            </select>
          </div>
          {!fromGame && !modal?.creatingContext ? (
            <div className="v2-field">
              <label htmlFor="charCreateSkin">适用原皮肤</label>
              <select
                id="charCreateSkin"
                className="v2-select"
                value={skinItemId}
                onChange={(e) => setSkinItemId(Number(e.target.value))}
              >
                <option value={0}>该角色全部原皮肤</option>
                {heroTargets.map((t) => {
                  const tid = f<number>(t, 'itemId') || 0;
                  return (
                    <option key={tid} value={tid}>
                      {f<string>(t, 'name')}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : null}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <input
              type="checkbox"
              checked={fromGame}
              onChange={(e) => setFromGame(e.target.checked)}
            />
            从游戏导出官方皮肤素材
          </label>

          {fromGame ? (
            <>
              <div className="v2-field">
                <label htmlFor="charCreateSource">导出哪套官方皮肤</label>
                <select
                  id="charCreateSource"
                  className="v2-select"
                  value={sourceId}
                  onChange={(e) => setSourceId(Number(e.target.value))}
                >
                  {heroTargets.map((t) => {
                    const tid = f<number>(t, 'itemId') || 0;
                    return (
                      <option key={tid} value={tid}>
                        {f<string>(t, 'name')}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="v2-field">
                <label htmlFor="charCreateCache">热更新资源缓存</label>
                <input
                  id="charCreateCache"
                  placeholder="com.unity.addressables 目录"
                  value={cache}
                  onChange={(e) => setCache(e.target.value)}
                />
                <small>导出所选皮肤的图片与二维动画作为编辑起点。</small>
              </div>
            </>
          ) : null}

          {templateStatus ? (
            <p className="v2-muted" role="status" aria-live="polite" style={{ fontSize: 12 }}>
              {templateStatus}
            </p>
          ) : null}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="v2-btn primary" disabled={fromGame && !sourceId}>
            {fromGame ? '导出所选皮肤并创建' : '创建'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
