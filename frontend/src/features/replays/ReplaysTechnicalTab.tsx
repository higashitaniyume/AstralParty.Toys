import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useI18n } from '@/i18n/context';
import { makeFrameSearch } from './replaySearch';
import { fmtNum, qualityTone } from './replayHelpers';
import {
  type ReplayReportPayload,
  type ReplayStatItem,
  useReplaysStore,
} from './replaysStore';
import styles from './ReplaysReport.module.css';

const QUALITY_CHART_COLORS: Record<string, string> = {
  blue: '#38bdf8',
  purple: '#a855f7',
  epic: '#c084fc',
  gold: '#f5b942',
  unknown: '#94a3b8',
};

const BAR_PALETTE = ['#38bdf8', '#f43f7e', '#f5b942', '#4ade80', '#a855f7', '#fb923c'];

function HorizontalStatChartCard({
  title,
  items,
  reduceMotion,
}: {
  title: string;
  items?: ReplayStatItem[];
  reduceMotion: boolean;
}) {
  const { ts } = useI18n();
  const list = useMemo(() => (items ?? []).slice(0, 12), [items]);
  const totalCount = useMemo(() => (items ?? []).reduce((s, x) => s + (x.count || 0), 0), [items]);

  if (!list.length) {
    return (
      <div className={styles.dataTableCard} style={{ padding: 18 }}>
        <h4 style={{ margin: '0 0 10px', fontSize: 15 }}>{title}</h4>
        <p style={{ color: 'var(--gp-text-muted)', fontSize: 12, margin: 0 }}>{ts('暂无统计数据')}</p>
      </div>
    );
  }

  const chartHeight = Math.max(220, list.length * 28 + 24);

  return (
    <div className={styles.dataTableCard} style={{ padding: 18 }}>
      <div className={styles.techStatHead}>
        <h4>{title}</h4>
        <span>
          {ts('合计')} {fmtNum(totalCount)}
        </span>
      </div>
      <div
        role="img"
        aria-label={title}
        style={{ width: '100%', height: chartHeight }}
      >
        <ResponsiveContainer
          width="100%"
          height={chartHeight}
          initialDimension={{ width: 360, height: chartHeight }}
        >
          <BarChart
            data={list}
            layout="vertical"
            margin={{ top: 4, right: 16, bottom: 4, left: 4 }}
            barCategoryGap="24%"
          >
            <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" horizontal={false} />
            <XAxis
              type="number"
              allowDecimals={false}
              stroke="var(--gp-text-muted)"
              tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--v2-border)' }}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={132}
              stroke="var(--gp-text-muted)"
              tick={{ fill: 'var(--gp-text-sub)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v) => {
                const s = String(v ?? '');
                return s.length > 18 ? `${s.slice(0, 17)}…` : s;
              }}
            />
            <Tooltip
              cursor={{ fill: 'rgba(255,255,255,0.04)' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const item = payload[0]?.payload as ReplayStatItem | undefined;
                if (!item) return null;
                return (
                  <div className={styles.performanceTooltip} style={{ marginTop: 0 }}>
                    <strong>{item.name}</strong>
                    <span>
                      {fmtNum(item.count)} 次（{((item.percent || 0) * 100).toFixed(1)}%）
                    </span>
                  </div>
                );
              }}
            />
            <Bar
              dataKey="count"
              radius={[0, 5, 5, 0]}
              isAnimationActive={!reduceMotion}
            >
              {list.map((entry, idx) => (
                <Cell key={entry.name} fill={BAR_PALETTE[idx % BAR_PALETTE.length]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function QualityPieStatCard({
  title,
  items,
  reduceMotion,
}: {
  title: string;
  items?: ReplayStatItem[];
  reduceMotion: boolean;
}) {
  const { ts } = useI18n();
  const list = items ?? [];
  const totalCount = useMemo(() => list.reduce((s, x) => s + (x.count || 0), 0), [list]);

  if (!list.length) {
    return (
      <div className={styles.dataTableCard} style={{ padding: 18 }}>
        <h4 style={{ margin: '0 0 10px', fontSize: 15 }}>{title}</h4>
        <p style={{ color: 'var(--gp-text-muted)', fontSize: 12, margin: 0 }}>{ts('暂无统计数据')}</p>
      </div>
    );
  }

  return (
    <div className={styles.dataTableCard} style={{ padding: 18 }}>
      <div className={styles.techStatHead}>
        <h4>{title}</h4>
        <span>
          {ts('共选')} {fmtNum(totalCount)} {ts('枚')}
        </span>
      </div>
      <div role="img" aria-label={title} style={{ width: '100%', height: 220 }}>
        <ResponsiveContainer
          width="100%"
          height={220}
          initialDimension={{ width: 320, height: 220 }}
        >
          <PieChart>
            <Pie
              data={list}
              dataKey="count"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={84}
              paddingAngle={3}
              stroke="none"
              isAnimationActive={!reduceMotion}
            >
              {list.map((entry) => {
                const tone = qualityTone(entry.name);
                return (
                  <Cell
                    key={entry.name}
                    fill={QUALITY_CHART_COLORS[tone] ?? QUALITY_CHART_COLORS.unknown}
                  />
                );
              })}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const item = payload[0]?.payload as ReplayStatItem | undefined;
                if (!item) return null;
                return (
                  <div className={styles.performanceTooltip} style={{ marginTop: 0 }}>
                    <strong>{item.name}</strong>
                    <span>
                      {fmtNum(item.count)} 枚（{((item.percent || 0) * 100).toFixed(1)}%）
                    </span>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className={styles.techQualityLegend}>
        {list.map((entry) => {
          const tone = qualityTone(entry.name);
          const color = QUALITY_CHART_COLORS[tone] ?? QUALITY_CHART_COLORS.unknown;
          return (
            <div key={entry.name} className={styles.techQualityItem}>
              <i style={{ background: color }} aria-hidden="true" />
              <span>{entry.name}</span>
              <b>
                {fmtNum(entry.count)} ({((entry.percent || 0) * 100).toFixed(1)}%)
              </b>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ReplaysTechnicalTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const techPane = useReplaysStore((s) => s.techPane);
  const setTechPane = useReplaysStore((s) => s.setTechPane);
  const selectedFrame = useReplaysStore((s) => s.selectedFrame);
  const requestFrame = useReplaysStore((s) => s.requestFrame);
  const frameDetail = useReplaysStore((s) => s.frameDetail);
  const frameLoading = useReplaysStore((s) => s.frameLoading);

  const [protoQuery, setProtoQuery] = useState('');

  const search = useMemo(() => makeFrameSearch(report.frames ?? []), [report.frames]);
  const { rows: slice, total } = useMemo(
    () => techPane === 'proto' ? search(protoQuery) : { rows: [], total: 0 },
    [techPane, search, protoQuery],
  );
  const stats = report.statistics ?? {};
  const reduceMotion =
    typeof document !== 'undefined' && document.body.classList.contains('reduce-motion');

  const frameRows = useMemo(
    () => slice.map((f) => (
      <tr
        key={f.index}
        className={`${styles.protoFrameRow}${selectedFrame === f.index ? ` ${styles.selected}` : ''}`}
        onClick={() => requestFrame(f.index)}
      >
        <td>{f.index}</td>
        <td style={{ color: 'var(--gp-text-muted)', fontFamily: 'monospace' }}>
          {f.offsetText}
        </td>
        <td>{f.cmdId}</td>
        <td>
          <strong>{f.messageName}</strong>
        </td>
        <td>{fmtNum(f.payloadLength)} B</td>
      </tr>
    )),
    [slice, selectedFrame, requestFrame],
  );

  const detailText = useMemo(() => {
    if (frameLoading) return ts('正在解码 Protobuf 载荷…');
    if (frameDetail) {
      return `帧号: ${frameDetail.index} · ${frameDetail.offsetText}\nCMD: ${frameDetail.cmdId} · ${frameDetail.messageName}\n载荷大小: ${fmtNum(frameDetail.payloadLength)} 字节\n\n${frameDetail.detail}`;
    }
    return ts('请在左侧点击任意协议帧进行查看解码数据');
  }, [frameDetail, frameLoading, ts]);

  return (
    <div className={`${styles.replayView} ${styles.replayViewFlex}`}>
      <div className={styles.techPaneTabs} role="tablist" aria-label={ts('技术细节')}>
        <button
          type="button"
          role="tab"
          aria-selected={techPane === 'stats'}
          className={`${styles.subnavTab}${techPane === 'stats' ? ' active' : ''}`}
          onClick={() => setTechPane('stats')}
        >
          {ts('数据统计')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={techPane === 'proto'}
          className={`${styles.subnavTab}${techPane === 'proto' ? ' active' : ''}`}
          onClick={() => setTechPane('proto')}
        >
          {ts('原始协议帧')}
        </button>
      </div>

      {techPane === 'stats' ? (
        <div className={styles.techPaneScroll}>
          <div className={styles.techStatsGrid}>
            <HorizontalStatChartCard
              title={ts('协议命令统计')}
              items={stats.commands}
              reduceMotion={reduceMotion}
            />
            <HorizontalStatChartCard
              title={ts('去重玩家动作统计')}
              items={stats.actions}
              reduceMotion={reduceMotion}
            />
            <QualityPieStatCard
              title={ts('筹码选择品质分布')}
              items={stats.relicQualities}
              reduceMotion={reduceMotion}
            />
          </div>
        </div>
      ) : (
        <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }}>
          <div className={styles.protocolSplitLayout}>
            <div className={styles.dataTableCard}>
              <div className={styles.tableFilterBar}>
                <span style={{ fontSize: 13, color: 'var(--gp-text-sub)' }}>
                  显示 {slice.length.toLocaleString()} / {total.toLocaleString()} 帧
                </span>
                <input
                  type="search"
                  className={`v2-input ${styles.tableSearchInput}`}
                  value={protoQuery}
                  onChange={(e) => setProtoQuery(e.target.value)}
                  placeholder={ts('搜索帧号、CMD、消息名...')}
                  aria-label={ts('搜索帧号、CMD、消息名...')}
                />
              </div>
              <div
                className={styles.tableScrollWrap}
                tabIndex={0}
                role="region"
                aria-label={ts('原始协议帧')}
              >
                <table className={styles.lightTable}>
                  <thead>
                    <tr>
                      <th scope="col">{ts('帧')}</th>
                      <th scope="col">{ts('偏移')}</th>
                      <th scope="col">CMD</th>
                      <th scope="col">{ts('消息类型')}</th>
                      <th scope="col">{ts('载荷字节')}</th>
                    </tr>
                  </thead>
                  <tbody>{frameRows}</tbody>
                </table>
              </div>
            </div>

            <div className={styles.frameDetailBox}>
              <h4>{ts('协议载荷解码详情')}</h4>
              <pre className={styles.protoFramePre}>{detailText}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
