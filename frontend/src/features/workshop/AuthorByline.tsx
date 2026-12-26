import type { MouseEvent } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { authorSlugFor, formatAuthorByline } from './workshopHelpers';
import {
  type WorkshopAuthorRef,
  type WorkshopAuthorReturnPage,
  useWorkshopStore,
} from './workshopStore';
import styles from './Workshop.module.css';

export function AuthorByline({
  owner,
  declaredAuthor,
  returnPage = 'workshop',
  showAvatar = false,
}: {
  owner?: WorkshopAuthorRef | null;
  declaredAuthor?: string;
  returnPage?: WorkshopAuthorReturnPage;
  showAvatar?: boolean;
}) {
  const { t } = useI18n();
  const navigate = useAppStore((s) => s.navigate);
  const openAuthorState = useWorkshopStore((s) => s.openAuthorState);
  const consent = useWorkshopStore((s) => s.consent);
  const openConsentModal = useWorkshopStore((s) => s.openConsentModal);

  const slug = authorSlugFor(owner);
  const { primary, secondary } = formatAuthorByline(
    owner,
    declaredAuthor,
    t('workshop.anonymous'),
  );
  const initial = primary.trim().slice(0, 1).toUpperCase() || '?';

  const handleOpenAuthor = (e: MouseEvent) => {
    e.stopPropagation();
    if (!slug) return;
    if (consent !== 'granted') {
      openConsentModal();
      return;
    }
    openAuthorState(slug, returnPage);
    navigate('workshopAuthor');
    post({ type: 'workshopAuthor', slug });
  };

  if (!slug) {
    return <span className="workshop-author-plain">{primary}</span>;
  }

  return (
    <span className={styles.workshopAuthorByline}>
      <button
        type="button"
        className={styles.workshopAuthorLink}
        title={t('workshop.author_open_profile', { name: primary })}
        onClick={handleOpenAuthor}
      >
        {showAvatar ? (
          <span className={`${styles.workshopAvatar} ${styles.workshopAvatarXs}`} aria-hidden="true">
            {owner?.avatarUrl ? (
              <img src={owner.avatarUrl} alt="" loading="lazy" />
            ) : (
              <span>{initial}</span>
            )}
          </span>
        ) : null}
        <span className={styles.workshopAuthorName}>{primary}</span>
      </button>
      {secondary ? (
        <span className={styles.workshopAuthorDeclared} title={t('workshop.author_declared_hint')}>
          · {secondary}
        </span>
      ) : null}
    </span>
  );
}
