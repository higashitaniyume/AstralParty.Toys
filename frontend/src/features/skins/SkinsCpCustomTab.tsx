import { useEffect, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import {
  FilmIcon,
  GraphicEqIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import { fmtBytes, SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';
import styles from './SkinsContentPatcher.module.css';
import sharedStyles from './SkinsLayout.module.css';

const TARGET_TYPES = [
  {
    value: 'Texture',
    label: 'Texture（2D 贴图）',
    placeholder: '例如 UT_HandCard_10001 或 UT_Hero_101',
    fileHint: '支持 PNG / JPG 图片',
  },
  {
    value: 'Video',
    label: 'Video（游戏视频 .usm）',
    placeholder: '例如 VSkill_Hero124_03 或 VDice_72130',
    fileHint: '支持视频 / GIF 裁剪转 .usm，或直接选 .usm',
  },
  {
    value: 'CardVideo',
    label: 'CardVideo（普通动态卡面）',
    placeholder: '卡牌数字 ID，例如 10001',
    fileHint: '支持视频 / GIF 裁剪为 404×400 .usm，或直接选 .usm',
  },
  {
    value: 'CardVideoFull',
    label: 'CardVideoFull（全图动态卡面）',
    placeholder: '卡牌数字 ID，例如 10001',
    fileHint: '支持视频 / GIF 裁剪为 880×1205 .usm，或直接选 .usm',
  },
  {
    value: 'Audio',
    label: 'Audio（音效 / 语音 / BGM）',
    placeholder: '音频 ID 或事件名，例如 1001 或 bgm_lobby',
    fileHint: '支持 .wav 文件或直接静音',
  },
  {
    value: 'Card',
    label: 'Card（卡面贴图按 ID）',
    placeholder: '卡牌数字 ID，例如 10001',
    fileHint: '支持 PNG / JPG 图片',
  },
  {
    value: 'CardSfw',
    label: 'CardSfw（SFW 卡面按 ID）',
    placeholder: '卡牌数字 ID，例如 10001',
    fileHint: '支持 PNG / JPG 图片',
  },
  {
    value: 'Raw',
    label: '完整 Target（自行输入前缀）',
    placeholder: '例如 Texture:UT_... 或 Video:VSkill_...',
    fileHint: '按目标前缀自动识别文件类型',
  },
] as const;

const FILTER_KINDS = [
  { id: 'all', label: '全部' },
  { id: 'image', label: '贴图' },
  { id: 'video', label: '视频' },
  { id: 'audio', label: '音频' },
  { id: 'anim', label: '动作' },
  { id: 'other', label: '其他' },
] as const;

export function CpCustomRulesPanel({ packId }: { packId: string }) {
  const loadedForPack = useSkinsStore((s) => s.cpCustomRulesLoadedForPack);
  const rules = useSkinsStore((s) => s.cpCustomRules);

  const [targetType, setTargetType] = useState<string>('Texture');
  const [targetKey, setTargetKey] = useState('');
  const [logName, setLogName] = useState('');
  const [channel, setChannel] = useState('Sfx');
  const [volume, setVolume] = useState('1.0');
  const [loop, setLoop] = useState(true);

  const [kindFilter, setKindFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (packId && loadedForPack !== packId) {
      post({ type: 'cpGetCustomRules', packId });
    }
  }, [packId, loadedForPack]);

  const currentTypeSpec = useMemo(
    () => TARGET_TYPES.find((t) => t.value === targetType) ?? TARGET_TYPES[0],
    [targetType],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rules.filter((r) => {
      if (kindFilter !== 'all' && r.mediaKind !== kindFilter) return false;
      if (!q) return true;
      return (
        r.target.toLowerCase().includes(q) ||
        r.fromFile.toLowerCase().includes(q) ||
        r.logName.toLowerCase().includes(q)
      );
    });
  }, [rules, kindFilter, query]);

  const handlePickFile = (e: React.FormEvent) => {
    e.preventDefault();
    const key = targetKey.trim();
    if (!key) return;
    post({
      type: 'cpPickCustomRuleFile',
      packId,
      targetType,
      targetKey: key,
      logName: logName.trim(),
      channel,
      volume: Number(volume) || 1.0,
      loop,
    });
  };

  return (
    <div className={styles.cpPanelStack}>
      {/* 新增 / 覆盖任意自定义 Key 规则 */}
      <form className={`v2-card ${styles.cpCustomAddCard}`} onSubmit={handlePickFile}>
        <div>
          <strong style={{ fontSize: 13.5 }}>按 Key 自定义替换资源</strong>
          <p className="v2-muted" style={{ fontSize: 12, margin: '2px 0 0' }}>
            直接指定 Content Patcher 的目标类型与资源 Key（例如任意 UI 贴图、技能视频、隐藏卡面或音效事件），选择本地文件后自动写入当前内容包。
          </p>
        </div>

        <div className={styles.cpCustomFormGrid}>
          <label className={sharedStyles.cpField}>
            <span>资源类型</span>
            <select
              className="v2-select"
              value={targetType}
              onChange={(e) => setTargetType(e.target.value)}
            >
              {TARGET_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <label className={sharedStyles.cpField}>
            <span>目标 Key</span>
            <input
              type="text"
              className="v2-input"
              placeholder={currentTypeSpec.placeholder}
              value={targetKey}
              onChange={(e) => setTargetKey(e.target.value)}
              required
            />
          </label>

          <label className={sharedStyles.cpField}>
            <span>备注名（可选）</span>
            <input
              type="text"
              className="v2-input"
              placeholder="便于识别此条规则"
              value={logName}
              onChange={(e) => setLogName(e.target.value)}
            />
          </label>
        </div>

        {targetType === 'Audio' ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <label className={sharedStyles.cpField} style={{ width: 120 }}>
              <span>通道</span>
              <select className="v2-select" value={channel} onChange={(e) => setChannel(e.target.value)}>
                <option value="Sfx">Sfx（音效）</option>
                <option value="Voice">Voice（语音）</option>
                <option value="Bgm">Bgm（音乐）</option>
              </select>
            </label>
            <label className={sharedStyles.cpField} style={{ width: 100 }}>
              <span>音量 (0-2)</span>
              <input
                type="number"
                className="v2-input"
                step="0.1"
                min="0"
                max="2"
                value={volume}
                onChange={(e) => setVolume(e.target.value)}
              />
            </label>
            {channel === 'Bgm' ? (
              <label className={sharedStyles.cpTogglePill} style={{ marginTop: 18 }}>
                <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
                <span>循环播放</span>
              </label>
            ) : null}
          </div>
        ) : null}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <span className="v2-muted" style={{ fontSize: 12 }}>
            {currentTypeSpec.fileHint}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            {targetType === 'Audio' ? (
              <button
                type="button"
                className="v2-btn line"
                disabled={!targetKey.trim()}
                onClick={() =>
                  post({
                    type: 'cpMuteCustomAudio',
                    packId,
                    targetKey: targetKey.trim(),
                    logName: logName.trim(),
                    channel,
                  })
                }
              >
                设为静音
              </button>
            ) : null}
            <button type="submit" className="v2-btn primary" disabled={!targetKey.trim()}>
              <PlusIcon /> 选择文件并替换
            </button>
          </div>
        </div>
      </form>

      {/* 已有规则筛选与管理 */}
      <div className="v2-toolbar">
        <div className="v2-chips" role="tablist" aria-label="规则类型筛选">
          {FILTER_KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              role="tab"
              aria-selected={kindFilter === k.id}
              className={`${sharedStyles.v2Chip} ${kindFilter === k.id ? 'on' : ''}`}
              onClick={() => setKindFilter(k.id)}
            >
              {k.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div className="v2-search" style={{ minWidth: 220 }}>
            <SearchIcon />
            <input
              type="search"
              placeholder="搜索 Target Key 或文件路径…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="v2-btn ghost"
            title="刷新"
            aria-label="刷新规则列表"
            onClick={() => post({ type: 'cpGetCustomRules', packId })}
          >
            <RefreshIcon />
          </button>
        </div>
      </div>

      {loadedForPack !== packId ? (
        <SkinsSkeletonGrid count={4} />
      ) : filtered.length === 0 ? (
        <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
          <span className="v2-muted">
            {rules.length === 0 ? '当前内容包还没有替换规则，可通过上方表单添加。' : '没有匹配的规则'}
          </span>
        </div>
      ) : (
        <div className={styles.cpCustomRuleList}>
          {filtered.map((r) => (
            <div key={`${r.index}-${r.target}`} className={`v2-card ${styles.cpCustomRuleRow}${!r.enabled ? ` ${styles.isDisabled}` : ''}`}>
              <div className={styles.cpCustomRuleThumb}>
                {r.mediaKind === 'image' && r.previewUrl ? (
                  <img src={r.previewUrl} alt={r.target} loading="lazy" />
                ) : r.mediaKind === 'video' && r.previewUrl ? (
                  <img src={r.previewUrl} alt={r.target} loading="lazy" />
                ) : r.mediaKind === 'video' ? (
                  <FilmIcon size={20} />
                ) : r.mediaKind === 'audio' ? (
                  <GraphicEqIcon size={20} />
                ) : (
                  <span style={{ fontSize: 11, fontWeight: 700 }}>{r.targetType.slice(0, 4)}</span>
                )}
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <code style={{ fontSize: 12.5, fontWeight: 600, wordBreak: 'break-all' }}>{r.target}</code>
                  <span className="v2-tag">{r.targetType}</span>
                  {r.fullCard ? <span className="v2-tag blue">全图</span> : null}
                  {!r.enabled ? <span className="v2-tag warn">已停用</span> : null}
                </div>
                <div className="v2-muted" style={{ fontSize: 12, marginTop: 3, wordBreak: 'break-all' }}>
                  {r.fromFile ? r.fromFile : r.mediaKind === 'audio' ? '（静音）' : '（内联规则）'}
                  {r.fileSizeBytes > 0 ? ` · ${fmtBytes(r.fileSizeBytes)}` : ''}
                  {r.logName && r.logName !== r.target ? ` · ${r.logName}` : ''}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <label className="v2-switch" title={r.enabled ? '已启用' : '已停用'}>
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    aria-label={`启用规则 ${r.target}`}
                    onChange={(e) =>
                      post({
                        type: 'cpToggleCustomRule',
                        packId,
                        target: r.target,
                        enabled: e.target.checked,
                      })
                    }
                  />
                  <span />
                </label>

                {r.mediaKind !== 'anim' && r.mediaKind !== 'data' ? (
                  <button
                    type="button"
                    className="v2-btn line"
                    title="重新选择替换文件"
                    onClick={() =>
                      post({
                        type: 'cpPickCustomRuleFile',
                        packId,
                        targetType: r.targetType,
                        targetKey: r.targetKey,
                        logName: r.logName,
                        channel: r.channel || 'Sfx',
                        volume: r.volume ?? 1.0,
                        loop: r.loop ?? true,
                      })
                    }
                  >
                    <UploadIcon /> 替换
                  </button>
                ) : null}

                <button
                  type="button"
                  className="v2-btn ghost"
                  title="删除规则"
                  aria-label={`删除 ${r.target}`}
                  onClick={() => post({ type: 'cpRemoveCustomRule', packId, target: r.target })}
                >
                  <TrashIcon />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
