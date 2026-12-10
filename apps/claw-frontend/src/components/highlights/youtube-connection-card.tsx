'use client';

import { HighlightYoutubeAccountStatus, HighlightYoutubeAvailability } from '@claw/shared-types';
import Link from 'next/link';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { HighlightTermsNotice } from '@/components/highlights/highlight-terms-notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { HIGHLIGHTS_YOUTUBE_PANEL_ID } from '@/constants/highlight.constants';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import { useYoutubeConnection } from '@/hooks/highlights/use-youtube-connection';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';

/** Optional YouTube upload: connect, reconnect or disconnect. Download never needs it. */
export function YoutubeConnectionCard(): React.ReactElement | null {
  const card = useYoutubeConnection();
  const { t } = card;
  const isNotConfigured = card.availability === HighlightYoutubeAvailability.NOT_CONFIGURED;
  const canAdd = card.canConnect && card.accounts.length === 0;
  // Without new work (ADR-242) the card only manages channels already connected.
  if (!card.isNewWorkAllowed && card.accounts.length === 0) {
    return null;
  }
  return (
    <section
      id={HIGHLIGHTS_YOUTUBE_PANEL_ID}
      ref={card.cardRef}
      tabIndex={-1}
      aria-labelledby={`${HIGHLIGHTS_YOUTUBE_PANEL_ID}-title`}
      className="border-border bg-card flex flex-col gap-3 rounded-lg border p-4"
    >
      <div className="space-y-1">
        <h2 id={`${HIGHLIGHTS_YOUTUBE_PANEL_ID}-title`} className="text-base font-semibold">
          {t('highlights.youtube.cardTitle')}
        </h2>
        <p className="text-muted-foreground text-sm">{t('highlights.youtube.cardDescription')}</p>
      </div>
      {card.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('highlights.youtube.loading')}</p>
      ) : null}
      {card.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('highlights.youtube.error')}</p>
          <Button variant="outline" size="sm" onClick={card.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {isNotConfigured ? (
        <p className="text-sm">{t('highlights.publish.youtubeNotConfigured')}</p>
      ) : null}
      {isNotConfigured && card.isAdmin ? (
        <Link
          className="touch:inline-flex touch:min-h-11 touch:items-center self-start text-sm underline"
          href={ROUTES.ADMIN_HIGHLIGHTS}
        >
          {t('highlights.youtube.adminSetup')}
        </Link>
      ) : null}
      {card.availability === HighlightYoutubeAvailability.DISABLED ? (
        <p className="text-sm">{t('highlights.publish.youtubeDisabled')}</p>
      ) : null}
      {canAdd ? <p className="text-sm">{t('highlights.youtube.noAccounts')}</p> : null}
      <ul className="grid grid-cols-1 gap-2">
        {card.accounts.map((account) => (
          <li key={account.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <bdi className="truncate text-sm font-medium">{account.channelTitle}</bdi>
              <Badge variant="outline">
                {t(highlightEnumKey(HighlightEnumSection.ACCOUNT_STATUS, account.status))}
              </Badge>
              {account.downloadScopeGranted === true ? (
                <span className="text-muted-foreground text-xs">
                  {t('highlights.youtube.downloadScopeGranted')}
                </span>
              ) : null}
            </span>
            <span className="flex gap-2">
              {account.status === HighlightYoutubeAccountStatus.ACTIVE ||
              !card.isNewWorkAllowed ? null : (
                <Button
                  size="sm"
                  onClick={card.connect}
                  isLoading={card.isConnecting}
                  disabled={!card.canConnect || card.isConnecting}
                >
                  {t('highlights.youtube.reconnect')}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => card.askDisconnect(account.id)}>
                {t('highlights.youtube.disconnect')}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {canAdd ? (
        <Button className="self-start" onClick={card.connect} isLoading={card.isConnecting}>
          {t('highlights.youtube.connect')}
        </Button>
      ) : null}
      <HighlightTermsNotice t={t} />
      <ConfirmDialog
        open={card.disconnectId !== null}
        onOpenChange={(open) => (open ? undefined : card.dismissDisconnect())}
        title={t('highlights.youtube.disconnectTitle')}
        description={t('highlights.youtube.disconnectDescription')}
        confirmLabel={t('highlights.youtube.disconnect')}
        cancelLabel={t('common.cancel')}
        onConfirm={card.confirmDisconnect}
        isConfirming={card.isDisconnecting}
      />
    </section>
  );
}
