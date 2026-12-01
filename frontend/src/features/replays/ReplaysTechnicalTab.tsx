import { useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { fmtNum } from './replayHelpers';
import {
  type ReplayReportPayload,
  type ReplayStatItem,
  useReplaysStore,
} from './replaysStore';

function StatBlock({ title, items }: { title: string; items?: ReplayStatItem[] }) {
  const { ts } = useI18n();
  const list = items ?? [];
  const max = Math.max(1, ...list.map((x) => x.count || 0));

  return (
    <div className="data-table-card" style={{ padding: 18 }}>
      <h4 style={{ margin: '0 0 14px', fontSize: 15 }}>{title}</h4>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {list.length ? (
          list.map((x) => {
            const count = x.count || 0;
            const pct = ((x.percent || 0) * 100).toFixed(1);
            const barWidth = ((count / max) * 100).toFixed(2);
            return (
              <div key={x.name} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                  <span style={{ fontWeight: 600 }}>{x.name}</span>
                  <span style={{ color: 'var(--gp-text-muted)' }}>
                    {fmtNum(count)} ({pct}%)
                  </span>
                </div>
                <div
                  style={{
                    height: 8,
                    background: 'rgba(255,255,255,0.08)',
                    borderRadius: 4,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${barWidth}%`,
                      background: 'linear-gradient(90deg, #ff1776, #a855f7)',
                      borderRadius: 4,
                    }}
                  />
                </div>
              </div>
            );
          })
        ) : (
          <p style={{ color: 'var(--gp-text-muted)', fontSize: 12, margin: 0 }}>{ts('暂无统计数据')}</p>
        )}
      </div>
    </div>
  );
}

export function ReplaysTechnicalTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const techPane = useReplaysStore((s) => s.techPane);
  const setTechPane = useReplaysStore((s) => s.setTechPane);
  const selectedFrame = useReplaysStore((s) => s.selectedFrame);
  const setSelectedFrame = useReplaysStore((s) => s.setSelectedFrame);
  const frameDetail = useReplaysStore((s) => s.frameDetail);
  const frameLoading = useReplaysStore((s) => s.frameLoading);

  const [protoQuery, setProtoQuery] = useState('');

  const allFrames = report.frames ?? [];
  const filteredFrames = useMemo(() => {
    const q = protoQuery.trim().toLowerCase();
    if (!q) return allFrames;
    return allFrames.filter((f) =>
      `${f.index} ${f.offsetText} ${f.cmdId} ${f.messageName}`.toLowerCase().includes(q),
    );
  }, [allFrames, protoQuery]);
  const slice = filteredFrames.slice(0, 600);
  const stats = report.statistics ?? {};

  const detailText = useMemo(() => {
    if (frameLoading) return ts('正在解码 Protobuf 载荷…');
    if (frameDetail) {
      return `帧号: ${frameDetail.index} · ${frameDetail.offsetText}\nCMD: ${frameDetail.cmdId} · ${frameDetail.messageName}\n载荷大小: ${fmtNum(frameDetail.payloadLength)} 字节\n\n${frameDetail.detail}`;
    }
    return ts('请在左侧点击任意协议帧进行查看解码数据');
  }, [frameDetail, frameLoading, ts]);

  return (
    <div className="replay-view replay-view-flex">
      <div className="tech-pane-tabs" role="tablist" aria-label={ts('技术细节')}>
        <button
          type="button"
          role="tab"
          aria-selected={techPane === 'stats'}
          className={`subnav-tab${techPane === 'stats' ? ' active' : ''}`}
          onClick={() => setTechPane('stats')}
        >
          {ts('数据统计')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={techPane === 'proto'}
          className={`subnav-tab${techPane === 'proto' ? ' active' : ''}`}
          onClick={() => setTechPane('proto')}
        >
          {ts('原始协议帧')}
        </button>
      </div>

      {techPane === 'stats' ? (
        <div className="tech-pane-scroll">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: 20,
            }}
          >
            <StatBlock title={ts('协议命令统计')} items={stats.commands} />
            <StatBlock title={ts('去重玩家动作统计')} items={stats.actions} />
            <StatBlock title={ts('筹码选择品质分布')} items={stats.relicQualities} />
          </div>
        </div>
      ) : (
        <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }}>
          <div className="protocol-split-layout">
            <div className="data-table-card">
              <div className="table-filter-bar">
                <span style={{ fontSize: 13, color: 'var(--gp-text-sub)' }}>
                  显示 {slice.length.toLocaleString()} / {filteredFrames.length.toLocaleString()} 帧
                </span>
                <input
                  type="search"
                  className="table-search-input"
                  value={protoQuery}
                  onChange={(e) => setProtoQuery(e.target.value)}
                  placeholder={ts('搜索帧号、CMD、消息名...')}
                  aria-label={ts('搜索帧号、CMD、消息名...')}
                />
              </div>
              <div
                className="table-scroll-wrap"
                tabIndex={0}
                role="region"
                aria-label={ts('原始协议帧')}
              >
                <table className="light-table">
                  <thead>
                    <tr>
                      <th scope="col">{ts('帧')}</th>
                      <th scope="col">{ts('偏移')}</th>
                      <th scope="col">CMD</th>
                      <th scope="col">{ts('消息类型')}</th>
                      <th scope="col">{ts('载荷字节')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slice.map((f) => (
                      <tr
                        key={f.index}
                        className={`proto-frame-row${selectedFrame === f.index ? ' selected' : ''}`}
                        onClick={() => {
                          setSelectedFrame(f.index);
                          post({ type: 'getFrame', index: f.index });
                        }}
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
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="frame-detail-box">
              <h4>{ts('协议载荷解码详情')}</h4>
              <pre className="proto-frame-pre">{detailText}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
