import { useMemo } from 'react';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import { SearchIcon } from '@/ui/icons';
import { hue, SkinsFrameHead, SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore, type FontVariant } from './skinsStore';
import sharedStyles from './SkinsLayout.module.css';

const SAMPLE_MAIN = '星引擎Party';
const SAMPLE_SUB = '星币 ×3 · Lv.12';
const MAX_RENDER = 200;

export function SkinsFontsTab({ onManageGames }: { onManageGames: () => void }) {
  const { ts } = useI18n();
  const { isUnsupported } = useTargetGuard();
  const navigate = useAppStore((s) => s.navigate);

  const fontsState = useSkinsStore((s) => s.fonts);
  const query = useSkinsStore((s) => s.fontsQuery);
  const onlyCjk = useSkinsStore((s) => s.fontsOnlyCjk);
  const setQuery = useSkinsStore((s) => s.setFontsQuery);
  const setOnlyCjk = useSkinsStore((s) => s.setFontsOnlyCjk);
  const chooseFontFamily = useSkinsStore((s) => s.chooseFontFamily);
  const toggleFontsApplyAll = useSkinsStore((s) => s.toggleFontsApplyAll);

  const visibleFonts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = [];
    for (const f of fontsState.fonts) {
      if (onlyCjk && !f.cjk) continue;
      if (q) {
        const hay = `${f.family || ''} ${f.display || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push(f);
      if (out.length >= MAX_RENDER) break;
    }
    return out;
  }, [fontsState.fonts, onlyCjk, query]);

  if (isUnsupported('fonts')) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        <TargetGuardNotice />
      </>
    );
  }

  return (
    <>
      <SkinsFrameHead onManageGames={onManageGames} />

      {!fontsState.loaded ? (
        <SkinsSkeletonGrid count={8} />
      ) : (
        <>
          {fontsState.error ? (
            <div className="v2-card v2-empty">{ts(fontsState.error)}</div>
          ) : !fontsState.installed ? (
            <div className="v2-card" style={{ padding: '16px 18px' }}>
              <b>{ts('还没有安装 FontMod')}</b>
              <p className="v2-muted" style={{ margin: '6px 0 12px' }}>
                {ts('字体替换由内置模组 FontMod 完成。请先到「模组」页安装或更新加载器，内置模组会一起装上。')}
              </p>
              <button
                type="button"
                className="v2-btn primary"
                onClick={() => navigate('mods')}
              >
                {ts('去模组页')}
              </button>
            </div>
          ) : !fontsState.loaderEnabled ? (
            <div className="v2-card" style={{ padding: '16px 18px' }}>
              <b>{ts('FontMod 已被停用')}</b>
              <p className="v2-muted" style={{ margin: '6px 0 12px' }}>
                {fontsState.disabled
                  ? ts('模组被停在 disabled_mods 里，加载器不会加载它。到「模组」页启用后再回来。')
                  : ts('模组的 sidecar 标记为停用，加载器不会加载它。到「模组」页启用后再回来。')}
              </p>
              <button
                type="button"
                className="v2-btn primary"
                onClick={() => navigate('mods')}
              >
                {ts('去模组页')}
              </button>
            </div>
          ) : null}

          <div className="v2-toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
            <label className="v2-search">
              <SearchIcon />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={ts('搜索字体（中文名 / 英文名）')}
                spellCheck={false}
              />
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <label
                title={ts('只显示包含汉字的字体')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13,
                  color: 'var(--v2-text-soft)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <span className="v2-switch" style={{ display: 'inline-block' }}>
                  <input
                    type="checkbox"
                    checked={onlyCjk}
                    onChange={(e) => setOnlyCjk(e.target.checked)}
                  />
                  <span />
                </span>
                {ts('只看支持中文')}
              </label>
              <label
                title={ts('关闭后只替换默认正文，保留游戏原本的标题与数字字体')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13,
                  color: 'var(--v2-text-soft)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <span className="v2-switch" style={{ display: 'inline-block' }}>
                  <input
                    type="checkbox"
                    checked={fontsState.applyToAllFonts}
                    onChange={(e) => toggleFontsApplyAll(e.target.checked)}
                  />
                  <span />
                </span>
                {ts('同时替换标题 / 数字')}
              </label>
            </div>
            <span className="v2-top-spacer" />
            <button
              type="button"
              className="v2-btn ghost"
              disabled={!fontsState.fontFamily || fontsState.busy}
              onClick={() => chooseFontFamily('')}
            >
              {ts('恢复游戏默认')}
            </button>
          </div>

          <p className="v2-muted" style={{ margin: '-6px 0 12px' }}>
            <span className="v2-dot" />
            {fontsState.fontFamily ? (
              <>
                {ts('当前字体：')}<b>{fontsState.fontFamily}</b>
              </>
            ) : (
              ts('当前：游戏默认字体')
            )}
            {'　'}
            {ts(`共 ${fontsState.fonts.length} 个系统字体，显示 ${visibleFonts.length} 个；游戏运行中选中即时生效，未运行则下次启动生效。`)}
          </p>

          <div className={sharedStyles.v2Grid}>
            {visibleFonts.length ? (
              visibleFonts.map((f) => {
                const variants: FontVariant[] =
                  Array.isArray(f.variants) && f.variants.length
                    ? f.variants
                    : [{ label: '', family: f.family, weight: 400, style: 'normal', available: true }];
                const active = variants.find((v) => v.family === fontsState.fontFamily);
                const on = Boolean(active);
                const preview = active ?? variants[0] ?? {
                  label: '',
                  family: f.family,
                  weight: 400,
                  style: 'normal',
                  available: true,
                };
                const pickFamily = preview.family || f.family;
                const h = hue(f.family);
                const bg = `linear-gradient(135deg,hsl(${h},42%,26%),hsl(${(h + 42) % 360},38%,18%))`;

                return (
                  <div key={f.family} className={`v2-scheme ${on ? 'active' : ''}`}>
                    <button
                      type="button"
                      disabled={fontsState.busy}
                      title={pickFamily}
                      onClick={() => chooseFontFamily(pickFamily)}
                      style={{
                        display: 'block',
                        width: '100%',
                        padding: 0,
                        border: 0,
                        background: 'none',
                        color: 'inherit',
                        font: 'inherit',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <div
                        className={sharedStyles.thumb}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'center',
                          alignItems: 'center',
                          gap: 2,
                          background: bg,
                          fontFamily: `"${preview.family || f.family}", 'Microsoft YaHei', sans-serif`,
                          fontWeight: preview.weight || 400,
                          fontStyle: preview.style === 'italic' ? 'italic' : 'normal',
                          fontSize: 22,
                          lineHeight: 1.3,
                          whiteSpace: 'normal',
                          padding: 10,
                          textAlign: 'center',
                        }}
                      >
                        {on ? <span className="v2-badge pink">{ts('使用中')}</span> : null}
                        <span>{SAMPLE_MAIN}</span>
                        <span style={{ fontSize: 14, opacity: 0.85 }}>{SAMPLE_SUB}</span>
                      </div>
                      <div className={sharedStyles.info}>
                        <b>{f.display || f.family}</b>
                        <small>
                          {f.family}
                          {f.cjk ? (
                            ` · ${ts('支持中文')}`
                          ) : (
                            <>
                              {' · '}
                              <span style={{ color: '#ffb02e' }}>{ts('不含中文')}</span>
                            </>
                          )}
                        </small>
                      </div>
                    </button>
                    {variants.length > 1 ? (
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 4,
                          padding: '6px 8px 8px',
                          borderTop: '1px solid var(--v2-border)',
                        }}
                      >
                        {variants.map((v) => {
                          const vFamily = v.family || f.family;
                          const onV = Boolean(fontsState.fontFamily) && vFamily === fontsState.fontFamily;
                          const tip = v.available
                            ? vFamily
                            : ts(`${vFamily}（系统没有注册成独立字体名，游戏内选不了）`);
                          return (
                            <button
                              key={vFamily + (v.label || '')}
                              type="button"
                              disabled={fontsState.busy}
                              title={tip}
                              onClick={() => chooseFontFamily(vFamily)}
                              style={{
                                fontFamily: `"${vFamily}", 'Microsoft YaHei', sans-serif`,
                                fontWeight: v.weight || 400,
                                fontStyle: v.style === 'italic' ? 'italic' : 'normal',
                                fontSize: 11,
                                lineHeight: 1,
                                padding: '4px 8px',
                                borderRadius: 999,
                                border: `1px solid ${onV ? 'rgba(255,23,118,.55)' : 'var(--v2-border)'}`,
                                background: 'transparent',
                                color: onV ? 'var(--v2-text)' : 'var(--v2-text-soft)',
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {v.label ? ts(v.label) : ts('常规')}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })
            ) : (
              <div className="v2-empty" style={{ gridColumn: '1 / -1' }}>
                {ts('没有找到匹配的字体')}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
