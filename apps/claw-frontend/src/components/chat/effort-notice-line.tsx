'use client';

import { useTranslation } from '@/lib/i18n';
import type { EffortNotice, EffortNoticeLineProps } from '@/types/composer-effort.types';
import { effortLabelKey, readEffortNotice } from '@/utilities/composer-effort.utility';

function EffortNoticeText({ requested, applied }: EffortNotice): React.ReactElement {
  const { t } = useTranslation();
  const wanted = t(effortLabelKey(requested) ?? 'chat.composerMenu.effortExtraHigh');
  const appliedKey = applied === null ? undefined : effortLabelKey(applied);

  return (
    <p className="text-muted-foreground text-xs">
      {appliedKey === undefined
        ? t('chat.composerMenu.effortNoneNotice', { requested: wanted })
        : t('chat.composerMenu.effortNearestNotice', { requested: wanted, applied: t(appliedKey) })}
    </p>
  );
}

/** Says, under an answer, that its model lacks the picked level and what it got instead. */
export function EffortNoticeLine({ metadata }: EffortNoticeLineProps): React.ReactElement | null {
  const notice = readEffortNotice(metadata);
  return notice === null ? null : <EffortNoticeText {...notice} />;
}
