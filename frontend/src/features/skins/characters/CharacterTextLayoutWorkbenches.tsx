import { useEffect, useState, type CSSProperties } from 'react';
import { characterImageUrl } from '@/bridge/virtualUrl';
import { NumberInput } from '@/ui/NumberInput';
import { CheckIcon, ChevronDownIcon } from '@/ui/icons';
import type { CharacterManifest } from '../skinsStore';
import styles from '../SkinsCharacters.module.css';
import sharedStyles from '../SkinsLayout.module.css';
import { BackdropSeg, ensureSub, f, slotLabel } from './characterHelpers';

export function TextWorkbench({
  manifest,
  texts,
  textSlots,
  onSaveManifest,
}: {
  manifest: CharacterManifest;
  texts: Record<string, string>;
  textSlots: string[];
  onSaveManifest: (m: unknown, msg?: string) => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const s of textSlots) next[s] = texts[s] || '';
    setDraft(next);
  }, [texts, textSlots]);

  const shortKeys = ['Name', 'Nick', 'SkinShort'];
  const shortSlots = textSlots.filter((s) => shortKeys.includes(s));
  const longSlots = textSlots.filter((s) => !shortKeys.includes(s));

  const renderField = (s: string) => {
    const val = draft[s] ?? '';
    const rows = /Biography|Lines|SkinLong/.test(s) ? 4 : 2;
    return (
      <div className="v2-field" key={s}>
        <div className={styles.v2CFieldHead}>
          <label>
            {slotLabel(s)} <span className="v2-muted">{s}</span>
          </label>
          <span className={styles.v2CCharCount}>{val.length} 字</span>
        </div>
        <textarea
          rows={rows}
          maxLength={32000}
          placeholder="留空使用原版"
          value={val}
          onChange={(e) => setDraft((d) => ({ ...d, [s]: e.target.value }))}
        />
        {/^(Name|Biography)$/.test(s) ? (
          <small style={{ marginTop: 4 }}>这是人物共用文案，可能也会影响这个人物的其他皮肤</small>
        ) : null}
      </div>
    );
  };

  return (
    <div className={styles.v2CTextWb}>
      <div className={styles.v2CTextGrid}>
        <div className={`v2-card ${styles.v2CTextCard}`}>
          <h3>基础信息</h3>
          {shortSlots.map(renderField)}
        </div>
        <div className={`v2-card ${styles.v2CTextCard}`}>
          <h3>人物传记与台词</h3>
          {longSlots.map(renderField)}
        </div>
      </div>
      <div className="v2-toolbar">
        <button
          type="button"
          className="v2-btn primary"
          onClick={() => {
            const cloned = structuredClone(manifest);
            const tObj = ensureSub(cloned, 'texts');
            for (const s of textSlots) {
              if (draft[s]) tObj[s] = draft[s];
              else delete tObj[s];
            }
            onSaveManifest(cloned, '文案已保存');
          }}
        >
          <CheckIcon />
          保存文案
        </button>
        <span className="v2-muted" style={{ fontSize: 12.5 }}>
          留空的字段会在游戏里沿用原版文案
        </span>
      </div>
    </div>
  );
}

export function LayoutWorkbench({
  pkgId,
  manifest,
  layout,
  animations,
  images,
  backdrop,
  onBackdropChange,
  onSaveManifest,
  pushToast,
}: {
  pkgId: string;
  manifest: CharacterManifest;
  layout: Record<string, unknown>;
  animations: Record<string, Record<string, unknown>>;
  images: Record<string, string>;
  backdrop: 'check' | 'dark' | 'light';
  onBackdropChange: (b: 'check' | 'dark' | 'light') => void;
  onSaveManifest: (m: unknown, msg?: string) => void;
  pushToast: (msg: string) => void;
}) {
  const [pivotX, setPivotX] = useState(Number(f<number>(layout, 'pivotX') ?? 0.5));
  const [pivotY, setPivotY] = useState(Number(f<number>(layout, 'pivotY') ?? 0.1));
  const [ppu, setPpu] = useState(Number(f<number>(layout, 'pixelsPerUnit') ?? 100));
  const [scale, setScale] = useState(Number(f<number>(layout, 'scale') ?? 1));
  const [rawManifest, setRawManifest] = useState(() => JSON.stringify(manifest, null, 2));

  useEffect(() => {
    setPivotX(Number(f<number>(layout, 'pivotX') ?? 0.5));
    setPivotY(Number(f<number>(layout, 'pivotY') ?? 0.1));
    setPpu(Number(f<number>(layout, 'pixelsPerUnit') ?? 100));
    setScale(Number(f<number>(layout, 'scale') ?? 1));
  }, [layout]);

  useEffect(() => {
    setRawManifest(JSON.stringify(manifest, null, 2));
  }, [manifest]);

  let spritePath = (f<string[]>(animations.Idle, 'frames') || [])[0] || '';
  if (!spritePath) {
    for (const a of Object.values(animations)) {
      const fr = f<string[]>(a, 'frames');
      if (fr?.[0]) {
        spritePath = fr[0];
        break;
      }
    }
  }
  if (!spritePath) spritePath = images.Character || images.RolePhoto || '';

  const px = Math.min(1, Math.max(0, Number.isFinite(pivotX) ? pivotX : 0.5));
  const py = Math.min(1, Math.max(0, Number.isFinite(pivotY) ? pivotY : 0.1));
  const clampedPpu = Math.min(10000, Math.max(1, Number.isFinite(ppu) ? ppu : 100));
  const clampedScale = Math.min(20, Math.max(0.01, Number.isFinite(scale) ? scale : 1));
  const ratio = clampedScale * (100 / clampedPpu);
  const visualScale = Math.min(3.5, Math.max(0.12, ratio));
  const spriteStyle: CSSProperties = {
    transformOrigin: `${(px * 100).toFixed(2)}% ${((1 - py) * 100).toFixed(2)}%`,
    transform: `translate(${(-px * 100).toFixed(2)}%, ${(py * 100).toFixed(2)}%) scale(${visualScale.toFixed(3)})`,
  };

  const renderSlider = (
    label: string,
    hint: string,
    min: number,
    max: number,
    step: number,
    val: number,
    setVal: (n: number) => void,
  ) => (
    <div className="v2-field">
      <label>{label}</label>
      <small>{hint}</small>
      <div className={styles.v2CSliderRow}>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={val}
          aria-label={label}
          onChange={(e) => setVal(Number(e.target.value))}
        />
        <NumberInput min={min} max={max} step={step} value={val} onValueChange={setVal} />
      </div>
    </div>
  );

  return (
    <div className={styles.v2CLayoutWb}>
      <div className={styles.v2CLayoutGrid}>
        <div className={`v2-card ${styles.v2CLayoutForm}`}>
          <p className="v2-muted" style={{ margin: 0 }}>
            控制人物在地图上的位置和大小，不影响碰撞与移动。拖动滑块可在右侧实时预览脚底锚点。
          </p>
          {renderSlider('脚底锚点 X', '0～1，0.5 是水平正中', 0, 1, 0.01, pivotX, setPivotX)}
          {renderSlider('脚底锚点 Y', '0～1，从画布底部往上算', 0, 1, 0.01, pivotY, setPivotY)}
          {renderSlider('每单位像素 PPU', '数值越大，人物在地图上显得越小', 1, 10000, 1, ppu, setPpu)}
          {renderSlider('人物缩放', '乘在 PPU 上，1 = 原大小', 0.01, 20, 0.01, scale, setScale)}
          <div className="v2-toolbar" style={{ margin: '2px 0 0' }}>
            <button
              type="button"
              className="v2-btn primary"
              onClick={() => {
                const checks: Array<[string, number, number, number]> = [
                  ['脚底锚点 X', pivotX, 0, 1],
                  ['脚底锚点 Y', pivotY, 0, 1],
                  ['每单位像素 PPU', ppu, 1, 10000],
                  ['人物缩放', scale, 0.01, 20],
                ];
                const bad = checks.find(([, v, min, max]) => !(v >= min && v <= max));
                if (bad) {
                  pushToast(`${bad[0]} 超出范围（${bad[2]}～${bad[3]}）`);
                  return;
                }
                const cloned = structuredClone(manifest);
                const L = ensureSub(cloned, 'layout');
                const writeKey = (pascal: string, val: number) => {
                  const camel = (pascal[0] ?? '').toLowerCase() + pascal.slice(1);
                  L[Object.hasOwn(L, pascal) ? pascal : camel] = val;
                };
                writeKey('PivotX', pivotX);
                writeKey('PivotY', pivotY);
                writeKey('PixelsPerUnit', ppu);
                writeKey('Scale', scale);
                onSaveManifest(cloned, '布局已保存');
              }}
            >
              <CheckIcon />
              保存布局
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => {
                setPivotX(0.5);
                setPivotY(0.1);
                setPpu(100);
                setScale(1);
              }}
            >
              恢复默认值
            </button>
          </div>
        </div>

        <div className={`v2-card ${styles.v2CLayoutPreviewCard}`}>
          <div className={styles.v2CStageControls}>
            <b style={{ fontSize: 14 }}>脚底锚点与缩放预览</b>
            <BackdropSeg backdrop={backdrop} onChange={onBackdropChange} />
          </div>
          <div className={`${sharedStyles.v2CLayoutStage} ${sharedStyles.v2CStageBg} ${backdrop === 'dark' ? sharedStyles.bgDark : backdrop === 'light' ? sharedStyles.bgLight : sharedStyles.bgCheck}`}>
            <div className={styles.v2CLayoutAxisX} title="地图地面参考线" />
            <div className={styles.v2CLayoutAxisY} title="人物中心线" />
            {spritePath ? (
              <img
                className={styles.v2CLayoutSprite}
                src={characterImageUrl(pkgId, spritePath)}
                alt="布局预览"
                style={spriteStyle}
              />
            ) : (
              <div className={styles.v2CLayoutPlaceholder} style={spriteStyle}>
                无精灵图占位
              </div>
            )}
            <div className={styles.v2CLayoutAnchor} title="脚底锚点" />
          </div>
          <div className={styles.v2CLayoutReadout}>
            <span>
              锚点 ({px.toFixed(2)}, {py.toFixed(2)})
            </span>
            <span>
              等效倍率 {ratio.toFixed(2)}×{ratio !== visualScale ? '（预览比例已钳位）' : ''}
            </span>
          </div>
        </div>
      </div>

      <details className="v2-card">
        <summary>
          <div className="t">
            <b>完整清单（高级）</b>
            <small>直接编辑 JSON：原精灵名映射、自定义资源地址等</small>
          </div>
          <ChevronDownIcon />
        </summary>
        <div style={{ padding: '0 18px 16px' }}>
          <textarea
            className="v2-code"
            spellCheck={false}
            value={rawManifest}
            onChange={(e) => setRawManifest(e.target.value)}
          />
          <button
            type="button"
            className="v2-btn line"
            style={{ marginTop: 8 }}
            onClick={() => {
              try {
                const parsed = JSON.parse(rawManifest);
                onSaveManifest(parsed, '清单已保存');
              } catch (e) {
                pushToast(`清单 JSON 无效：${e instanceof Error ? e.message : String(e)}`);
              }
            }}
          >
            保存清单
          </button>
        </div>
      </details>
    </div>
  );
}
