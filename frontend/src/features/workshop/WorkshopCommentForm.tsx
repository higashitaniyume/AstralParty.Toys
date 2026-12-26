import { useEffect, useState, type FormEvent } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { ensureVoterId } from './workshopHelpers';
import { useWorkshopStore } from './workshopStore';
import styles from './WorkshopDetail.module.css';

const NICKNAME_KEY = 'forge.comment.nickname.v1';
const MAX_NICKNAME = 40;
const MAX_CONTENT = 2000;

function readSavedNickname(): string {
  try {
    return localStorage.getItem(NICKNAME_KEY) || '';
  } catch {
    return '';
  }
}

export function WorkshopCommentForm({
  kind,
  targetId,
}: {
  kind: 'mod' | 'resource';
  targetId: string;
}) {
  const { t } = useI18n();
  const showToast = useAppStore((s) => s.showToast);

  const consent = useWorkshopStore((s) => s.consent);
  const openConsentModal = useWorkshopStore((s) => s.openConsentModal);
  const commentPending = useWorkshopStore((s) => s.commentPending);
  const commentStatus = useWorkshopStore((s) => s.commentStatus);
  const commentMessage = useWorkshopStore((s) => s.commentMessage);
  const startCommentPost = useWorkshopStore((s) => s.startCommentPost);
  const resetCommentState = useWorkshopStore((s) => s.resetCommentState);

  const [nickname, setNickname] = useState<string>(readSavedNickname);
  const [content, setContent] = useState('');

  useEffect(() => {
    if (commentStatus === 'success') {
      setContent('');
    }
  }, [commentStatus]);

  useEffect(() => {
    resetCommentState();
    setContent('');
  }, [kind, targetId, resetCommentState]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (consent !== 'granted') {
      openConsentModal();
      return;
    }
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      showToast(t('workshop.comment_empty'));
      return;
    }
    const trimmedNick = nickname.trim().slice(0, MAX_NICKNAME);
    try {
      if (trimmedNick) localStorage.setItem(NICKNAME_KEY, trimmedNick);
      else localStorage.removeItem(NICKNAME_KEY);
    } catch {
      // ignore
    }

    const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    startCommentPost(requestId);
    post({
      type: 'workshopPostComment',
      requestId,
      kind,
      id: targetId,
      authorName: trimmedNick,
      content: trimmedContent,
      voterId: ensureVoterId(),
    });
  };

  return (
    <form className={styles.workshopCommentForm} onSubmit={handleSubmit}>
      <div className={styles.workshopCommentHead}>
        <div>
          <h4>{t('workshop.comments')}</h4>
          <p className={styles.workshopCommentPrivacy}>{t('workshop.comment_privacy')}</p>
        </div>
      </div>

      <div className={styles.workshopCommentField}>
        <label htmlFor="workshopCommentNick">{t('workshop.comment_nickname_label')}</label>
        <input
          id="workshopCommentNick"
          type="text"
          maxLength={MAX_NICKNAME}
          placeholder={t('workshop.comment_nickname_placeholder')}
          value={nickname}
          disabled={commentPending}
          onChange={(e) => setNickname(e.target.value)}
        />
      </div>

      <div className={styles.workshopCommentField}>
        <div className={styles.workshopCommentLabelRow}>
          <label htmlFor="workshopCommentBody">{t('workshop.comment_body_label')}</label>
          <span className={styles.workshopCommentCounter}>
            {content.length} / {MAX_CONTENT}
          </span>
        </div>
        <textarea
          id="workshopCommentBody"
          rows={5}
          maxLength={MAX_CONTENT}
          placeholder={t('workshop.comment_body_placeholder')}
          value={content}
          disabled={commentPending}
          onChange={(e) => {
            setContent(e.target.value);
            if (commentStatus) resetCommentState();
          }}
        />
      </div>

      {commentStatus === 'success' ? (
        <div className={`${styles.workshopCommentFeedback} ${styles.isOk}`} role="status">
          {t('workshop.comment_sent')}
        </div>
      ) : null}

      {commentStatus === 'error' && commentMessage ? (
        <div className={`${styles.workshopCommentFeedback} ${styles.isErr}`} role="alert">
          {commentMessage}
        </div>
      ) : null}

      <div className={styles.workshopCommentActions}>
        <button
          type="submit"
          className="v2-btn primary"
          disabled={commentPending || !content.trim()}
        >
          {commentPending ? t('workshop.comment_sending') : t('workshop.comment_submit')}
        </button>
      </div>
    </form>
  );
}
