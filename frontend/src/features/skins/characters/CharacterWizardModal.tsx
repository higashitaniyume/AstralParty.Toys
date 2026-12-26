import { Fragment, useEffect, useState } from 'react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { CheckIcon, CloseIcon, UploadIcon } from '@/ui/icons';
import {
  useSkinsStore,
  type CharacterManifest,
  type CharacterPkgProfile,
  type CharacterRule,
  type CharacterSchemeData,
  type CharacterSchemeProfile,
} from '../skinsStore';
import styles from '../SkinsCharacters.module.css';
import sharedStyles from '../SkinsLayout.module.css';
import { f } from './characterHelpers';

export function CharacterWizardModal({
  open,
  ruleId,
  scheme,
  heroes,
  targets,
  packages,
  gameDirectory,
  heroName,
  skinName,
  pkgName,
  onClose,
  onStartCreatePkg,
}: {
  open: boolean;
  ruleId: string | null;
  scheme: CharacterSchemeProfile;
  heroes: Array<{ id: number; name: string }>;
  targets: Array<Record<string, unknown>>;
  packages: CharacterPkgProfile[];
  gameDirectory: string;
  heroName: (id?: number) => string;
  skinName: (heroId: number, itemId?: number) => string;
  pkgName: (p?: CharacterPkgProfile) => string;
  onClose: () => void;
  onStartCreatePkg: (
    heroId: number,
    targetSkinItemId: number,
    officialSourceSkinItemId: number,
    binding: Record<string, unknown>,
  ) => void;
}) {
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);
  const pushToast = useAppStore((s) => s.showToast);
  const wizSavedNonce = useSkinsStore((s) => s.charWizSavedNonce);
  const wizSavedResult = useSkinsStore((s) => s.charWizSavedResult);

  const schemeId = f<string>(scheme, 'id') || '';
  const inner = f<CharacterSchemeData>(scheme, 'scheme');
  const rules = f<CharacterRule[]>(inner, 'rules') || [];

  const [step, setStep] = useState(1);
  const [heroId, setHeroId] = useState<number | null>(null);
  const [mode, setMode] = useState<'official' | 'package' | 'create' | null>(null);
  const [official, setOfficial] = useState(0);
  const [pkg, setPkg] = useState('');
  const [target, setTarget] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const existing = ruleId ? rules.find((r) => f<string>(r, 'id') === ruleId) : undefined;
    if (existing) {
      setStep(2);
      setHeroId(f<number>(existing, 'heroId') ?? null);
      setMode(f<string>(existing, 'customPackageId') ? 'package' : 'official');
      setOfficial(f<number>(existing, 'officialSourceSkinItemId') || 0);
      setPkg(f<string>(existing, 'customPackageId') || '');
      setTarget(f<number>(existing, 'targetSkinItemId') || 0);
    } else {
      setStep(1);
      setHeroId(null);
      setMode(null);
      setOfficial(0);
      setPkg('');
      setTarget(0);
    }
    setError('');
    setSaving(false);
  }, [open, ruleId]);

  useEffect(() => {
    if (!saving || !wizSavedNonce) return;
    if (wizSavedResult?.success) {
      setSaving(false);
      onClose();
      pushToast('已保存，完全退出并重启游戏后生效');
    } else {
      setSaving(false);
      setError(wizSavedResult?.error || '保存失败');
    }
  }, [wizSavedNonce]);

  const buildCopyScheme = () => ({
    Id: f<string>(inner, 'id') || schemeId,
    Name: f<string>(inner, 'name') || '',
    Author: f<string>(inner, 'author') || '',
    Description: f<string>(inner, 'description') || '',
    Rules: rules.map((r) => ({
      Id: f<string>(r, 'id'),
      HeroId: f<number>(r, 'heroId'),
      TargetSkinItemId: f<number>(r, 'targetSkinItemId'),
      OfficialSourceSkinItemId: f<number>(r, 'officialSourceSkinItemId'),
      CustomPackageId: f<string>(r, 'customPackageId') || '',
    })),
  });

  const handleFinish = () => {
    if (!heroId) return;
    const copy = buildCopyScheme();
    if (
      copy.Rules.some(
        (r) => r.Id !== ruleId && r.HeroId === heroId && r.TargetSkinItemId === target,
      )
    ) {
      setError('这个人物的同一款原皮肤已经配置过了，请编辑原来那一条。');
      return;
    }

    const rule = {
      Id: ruleId || 'rule-' + crypto.randomUUID(),
      HeroId: heroId,
      TargetSkinItemId: target,
      OfficialSourceSkinItemId: mode === 'official' ? official : official || 0,
      CustomPackageId: mode === 'official' ? '' : pkg,
    };

    if (mode === 'create') {
      onStartCreatePkg(heroId, target, official || 0, rule);
      return;
    }

    copy.Rules = copy.Rules.filter((r) => r.Id !== rule.Id).concat(rule);
    setSaving(true);
    post({ type: 'characterSchemesSave', id: schemeId, scheme: copy });
  };

  const tg = heroId ? targets.filter((t) => f<number>(t, 'heroId') === heroId) : [];
  const pk = heroId
    ? packages.filter(
        (p) => !f<string>(p, 'error') && f<number>(f<CharacterManifest>(p, 'manifest'), 'heroId') === heroId,
      )
    : [];
  const canNext =
    step === 1
      ? Boolean(heroId)
      : step === 2
        ? mode === 'official'
          ? official > 0
          : mode === 'package'
            ? Boolean(pkg)
            : mode === 'create'
        : true;
  const finishLabel = mode === 'create' ? '下一步：创建皮肤包' : ruleId ? '保存' : '添加到方案';

  return (
    <Dialog open={open} onClose={onClose} size="wide" label={ruleId ? '编辑人物皮肤' : '添加人物皮肤'}>
      <div className="v2-modal-head">
        <b>{ruleId ? '编辑人物皮肤' : '添加人物皮肤'}</b>
        <button type="button" className="v2-icon-btn" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>
      <div className={styles.v2WzBar}>
        {['选人物', '选外观', '替换范围'].map((lbl, idx) => (
          <Fragment key={lbl}>
            {idx > 0 ? <span className={styles.v2WzLine} /> : null}
            <span
              className={`${styles.v2WzStep} ${step === idx + 1 ? 'on' : step > idx + 1 ? 'done' : ''}`}
            >
              {step > idx + 1 ? <CheckIcon /> : idx + 1} {lbl}
            </span>
          </Fragment>
        ))}
      </div>

      <div className={styles.v2WzBody}>
        {step === 1 ? (
          <>
            <p className="v2-muted" style={{ margin: '0 0 12px' }}>
              给哪个人物换皮肤？
            </p>
            <div className={styles.v2Choices}>
              {heroes.map((h) => {
                const n = rules.filter((r) => f<number>(r, 'heroId') === h.id).length;
                return (
                  <button
                    key={h.id}
                    type="button"
                    className={`v2-choice ${heroId === h.id ? 'on' : ''}`}
                    onClick={() => {
                      setHeroId(h.id);
                      setMode(null);
                      setOfficial(0);
                      setPkg('');
                      setTarget(0);
                      setError('');
                    }}
                  >
                    <b>{h.name}</b>
                    <small>{n ? `方案里已有 ${n} 条` : '还没配置'}</small>
                  </button>
                );
              })}
            </div>
          </>
        ) : step === 2 ? (
          <>
            <p className="v2-muted" style={{ margin: '0 0 12px' }}>
              「{heroName(heroId ?? undefined)}」用什么外观？
            </p>
            <button
              type="button"
              className={`v2-choice ${styles.row} ${mode === 'official' ? 'on' : ''}`}
              onClick={() => {
                if (mode !== 'official') {
                  setMode('official');
                  setOfficial(0);
                  setPkg('');
                }
              }}
            >
              <b>官方皮肤</b>
              <small>直接换成游戏里已有的另一款皮肤</small>
            </button>
            {mode === 'official' ? (
              <div className={styles.v2Subpick}>
                {tg.length ? (
                  tg.map((t) => {
                    const id = f<number>(t, 'itemId') || 0;
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`${sharedStyles.v2Chip} ${official === id ? 'on' : ''}`}
                        onClick={() => setOfficial(id)}
                      >
                        {f<string>(t, 'name')}
                      </button>
                    );
                  })
                ) : (
                  <span className="v2-muted">没有可选的官方皮肤</span>
                )}
              </div>
            ) : null}

            <button
              type="button"
              className={`v2-choice ${styles.row} ${mode === 'package' ? 'on' : ''}`}
              onClick={() => {
                if (mode !== 'package') {
                  setMode('package');
                  setOfficial(0);
                  setPkg('');
                }
              }}
            >
              <b>已有的皮肤包</b>
              <small>
                {pk.length
                  ? `这个人物有 ${pk.length} 个自定义皮肤包`
                  : '这个人物还没有皮肤包，可以从 ZIP 导入'}
              </small>
            </button>
            {mode === 'package' ? (
              <div className={styles.v2Subpick}>
                {pk.map((p) => {
                  const id = f<string>(p, 'id') || '';
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`${sharedStyles.v2Chip} ${pkg === id ? 'on' : ''}`}
                      onClick={() => setPkg(id)}
                    >
                      {pkgName(p)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={`${sharedStyles.v2Chip} ghost`}
                  onClick={() => {
                    onClose();
                    post({
                      type: 'characterSchemesImportPackage',
                      id: schemeId,
                      gameDirectory,
                      binding: {
                        Id: 'rule-' + crypto.randomUUID(),
                        HeroId: heroId,
                        TargetSkinItemId: 0,
                        OfficialSourceSkinItemId: 0,
                        CustomPackageId: '',
                      },
                    });
                  }}
                >
                  <UploadIcon />
                  从 ZIP 导入…
                </button>
              </div>
            ) : null}

            {!ruleId ? (
              <button
                type="button"
                className={`v2-choice ${styles.row} ${mode === 'create' ? 'on' : ''}`}
                onClick={() => {
                  if (mode !== 'create') {
                    setMode('create');
                    setOfficial(0);
                    setPkg('');
                  }
                }}
              >
                <b>自己做一个</b>
                <small>新建皮肤包：下一步之后会打开创建表单，可以从游戏复制原皮肤当模板</small>
              </button>
            ) : null}
          </>
        ) : (
          <>
            <p className="v2-muted" style={{ margin: '0 0 12px' }}>
              替换「{heroName(heroId ?? undefined)}」的哪些原皮肤？
            </p>
            <div className={styles.v2Radios}>
              <label>
                <input
                  type="radio"
                  name="v2wzt"
                  checked={target === 0}
                  onChange={() => setTarget(0)}
                />
                全部原皮肤 <span className="v2-muted">（推荐）</span>
              </label>
              {tg.map((t) => {
                const id = f<number>(t, 'itemId') || 0;
                return (
                  <label key={id}>
                    <input
                      type="radio"
                      name="v2wzt"
                      checked={target === id}
                      onChange={() => setTarget(id)}
                    />
                    只替换「{f<string>(t, 'name')}」
                  </label>
                );
              })}
            </div>

            {mode !== 'official' ? (
              <details className="v2-mini" open={official > 0}>
                <summary>混合搭配（可选）</summary>
                <p className="v2-muted" style={{ margin: '6px 0' }}>
                  自定义素材优先，没改的部分沿用：
                </p>
                <select
                  className="v2-select"
                  value={official}
                  onChange={(e) => setOfficial(Number(e.target.value))}
                >
                  <option value={0}>原皮肤</option>
                  {tg.map((t) => {
                    const id = f<number>(t, 'itemId') || 0;
                    return (
                      <option key={id} value={id}>
                        官方「{f<string>(t, 'name')}」
                      </option>
                    );
                  })}
                </select>
              </details>
            ) : null}

            <div className={styles.v2WzSummary}>
              {heroName(heroId ?? undefined)} →{' '}
              {mode === 'official'
                ? `官方「${skinName(heroId!, official)}」`
                : mode === 'create'
                  ? '新的自定义皮肤包'
                  : pkgName(packages.find((p) => f<string>(p, 'id') === pkg))}
            </div>
          </>
        )}

        {error ? (
          <p className="v2-err" style={{ marginTop: 12 }}>
            {error}
          </p>
        ) : null}
      </div>

      <div className="v2-modal-foot">
        {step > 1 && !(ruleId && step === 2) ? (
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => {
              setStep((s) => s - 1);
              setError('');
            }}
          >
            上一步
          </button>
        ) : null}
        {ruleId ? (
          <button
            type="button"
            className="v2-btn danger"
            onClick={() => {
              const targetRule = rules.find((r) => f<string>(r, 'id') === ruleId);
              openConfirmDelete({
                title: `把「${heroName(heroId ?? undefined)}」从方案移除？`,
                okLabel: '移除',
                lines: [
                  '只删掉方案里的这一条配置',
                  f<string>(targetRule, 'customPackageId')
                    ? '用到的人物皮肤包不会被删除，以后还能再加回来'
                    : '',
                  f<boolean>(scheme, 'active') ? '这个方案正在启用，完全退出并重启游戏后生效' : '',
                ].filter(Boolean),
                onConfirm: () => {
                  post({ type: 'characterSchemesRemoveRule', id: schemeId, ruleId });
                  onClose();
                },
              });
            }}
          >
            从方案移除
          </button>
        ) : null}
        <span className="v2-top-spacer" />
        {step < 3 ? (
          <button
            type="button"
            className="v2-btn primary"
            disabled={!canNext}
            onClick={() => {
              setStep((s) => s + 1);
              setError('');
            }}
          >
            下一步
          </button>
        ) : (
          <button
            type="button"
            className="v2-btn primary"
            disabled={saving}
            onClick={handleFinish}
          >
            {saving ? '保存中…' : finishLabel}
          </button>
        )}
      </div>
    </Dialog>
  );
}
