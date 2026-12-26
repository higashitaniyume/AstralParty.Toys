import { useEffect } from 'react';
import { Megaphone, Pin, RefreshCw } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { post } from '@/bridge/host';
import { useForgeStore } from './forgeStore';
import { formatDate } from './workshopHelpers';
import styles from './Forge.module.css';

function levelMeta(level: string): { label: string; cls: string } {
  switch (level) {
    case 'important':
    case 'danger':
      return { label: '重要', cls: styles.isDanger ?? '' };
    case 'warning':
      return { label: '提醒', cls: styles.isPending ?? '' };
    case 'success':
      return { label: '公告', cls: styles.isSuccess ?? '' };
    default:
      return { label: '公告', cls: styles.isChanges ?? '' };
  }
}

export function ForgeAnnouncementsView() {
  const loading = useForgeStore((s) => s.announcementsLoading);
  const setLoading = useForgeStore((s) => s.setAnnouncementsLoading);
  const announcements = useForgeStore((s) => s.announcements);

  const load = () => {
    setLoading(true);
    post({ type: 'forgeAnnouncements' });
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={styles.forgeView} role="tabpanel" aria-labelledby="forge-section-tab-announcements">
      <div className={styles.forgeCard}>
        <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
          <h3 className={styles.forgeCardTitle}>
            <Megaphone size={16} aria-hidden="true" />
            Forge Hiynet 站点公告
          </h3>
          <button
            type="button"
            className="v2-btn line"
            style={{ height: 30, fontSize: 12 }}
            disabled={loading}
            onClick={load}
          >
            <RefreshCw size={13} aria-hidden="true" />
            刷新
          </button>
        </div>
      </div>

      {loading ? (
        <div className={styles.forgeCard}>
          <div className="v2-skel v2-skel-block" style={{ width: '40%', marginBottom: 10 }} />
          <div className="v2-skel v2-skel-block" style={{ width: '90%', height: 60 }} />
        </div>
      ) : announcements.length === 0 ? (
        <div className={styles.forgeEmpty}>
          <Megaphone size={28} aria-hidden="true" />
          <span>当前没有已发布的站点公告。</span>
        </div>
      ) : (
        announcements.map((item) => (
          <article key={item.id} className={styles.forgeCard}>
            <div className={styles.forgeCardHead}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {item.pinned ? (
                  <span className={`${styles.forgeStatusBadge} ${styles.isPending}`}>
                    <Pin size={11} aria-hidden="true" /> 置顶
                  </span>
                ) : null}
                <span className={`${styles.forgeStatusBadge} ${levelMeta(item.level).cls}`}>
                  {levelMeta(item.level).label}
                </span>
                <h4 style={{ margin: 0, fontSize: 15.5 }}>{item.title}</h4>
              </div>
              <span style={{ fontSize: 12, color: 'var(--gp-text-muted)' }}>
                {formatDate(item.updatedAt || item.createdAt)}
              </span>
            </div>
            <div className={styles.forgeMarkdown}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.content || ''}</ReactMarkdown>
            </div>
          </article>
        ))
      )}
    </div>
  );
}
