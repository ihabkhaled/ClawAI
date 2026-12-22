'use client';

import { HighlightYoutubeAccountStatus, HighlightYoutubeAvailability } from '@claw/shared-types';
import Link from 'next/link';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  HIGHLIGHT_TIKTOK_PRIVACY_URL,
  HIGHLIGHT_TIKTOK_TERMS_URL,
  HIGHLIGHTS_TIKTOK_PANEL_ID,
} from '@/constants/highlight-tiktok.constants';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import { useTiktokConnection } from '@/hooks/highlights/use-tiktok-connection';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';

/** Optional TikTok posting: connect, reconnect or disconnect. Download never needs it. */
export function TiktokConnectionCard(): React.ReactElement | null {
  const card = useTiktokConnection();
  const { t } = card;
  const hasAccounts = card.accounts.length > 0;
  const isNotConfigured = card.availability === HighlightYoutubeAvailability.NOT_CONFIGURED;
  // Without new work (ADR-242) the card only manages accounts already connected, and until an
  // admin saves the TikTok app only the admin needs to hear about it.
  if (!hasAccounts && (!card.isNewWorkAllowed || (isNotConfigured && !card.isAdmin))) {
    return null;
  }
  return (
    <section
      id={HIGHLIGHTS_TIKTOK_PANEL_ID}
      ref={card.cardRef}
      tabIndex={-1}
      aria-labelledby={`${HIGHLIGHTS_TIKTOK_PANEL_ID}-title`}
      className="border-border bg-card flex flex-col gap-3 rounded-lg border p-4"
    >
      <div className="space-y-1">
        <h2 id={`${HIGHLIGHTS_TIKTOK_PANEL_ID}-title`} className="text-base font-semibold">
          {t('highlights.tiktok.cardTitle')}
        </h2>
        <p className="text-muted-foreground text-sm">{t('highlights.tiktok.cardDescription')}</p>
      </div>
      {card.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('highlights.tiktok.loading')}</p>
      ) : null}
      {card.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('highlights.tiktok.error')}</p>
          <Button variant="outline" size="sm" onClick={card.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {isNotConfigured ? <p className="text-sm">{t('highlights.tiktok.notConfigured')}</p> : null}
      {isNotConfigured && card.isAdmin ? (
        <Link
          className="touch:inline-flex touch:min-h-11 touch:items-center self-start text-sm underline"
          href={ROUTES.ADMIN_HIGHLIGHTS}
        >
          {t('highlights.tiktok.adminSetup')}
        </Link>
      ) : null}
      {card.availability === HighlightYoutubeAvailability.DISABLED ? (
        <p className="text-sm">{t('highlights.tiktok.disabled')}</p>
      ) : null}
      {card.canConnect && !hasAccounts ? (
        <p className="text-sm">{t('highlights.tiktok.noAccounts')}</p>
      ) : null}
      <ul className="grid grid-cols-1 gap-2">
        {card.accounts.map((account) => (
          <li key={account.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <bdi className="truncate text-sm font-medium">{account.nickname}</bdi>
              <Badge variant="outline">
                {t(highlightEnumKey(HighlightEnumSection.ACCOUNT_STATUS, account.status))}
              </Badge>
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
                  {t('highlights.tiktok.reconnect')}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => card.askDisconnect(account.id)}>
                {t('highlights.tiktok.disconnect')}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {card.canConnect ? (
        <Button
          variant={hasAccounts ? 'outline' : 'default'}
          className="self-start"
          onClick={card.connect}
          isLoading={card.isConnecting}
        >
          {t(hasAccounts ? 'highlights.tiktok.connectAnother' : 'highlights.tiktok.connect')}
        </Button>
      ) : null}
      <p className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <a
          className="touch:inline-flex touch:min-h-11 touch:items-center underline"
          href={HIGHLIGHT_TIKTOK_TERMS_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('highlights.tiktok.termsLink')}
        </a>
        <a
          className="touch:inline-flex touch:min-h-11 touch:items-center underline"
          href={HIGHLIGHT_TIKTOK_PRIVACY_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('highlights.tiktok.privacyLink')}
        </a>
      </p>
      <ConfirmDialog
        open={card.disconnectId !== null}
        onOpenChange={(open) => (open ? undefined : card.dismissDisconnect())}
        title={t('highlights.tiktok.disconnectTitle')}
        description={t('highlights.tiktok.disconnectDescription')}
        confirmLabel={t('highlights.tiktok.disconnect')}
        cancelLabel={t('common.cancel')}
        onConfirm={card.confirmDisconnect}
        isConfirming={card.isDisconnecting}
      />
    </section>
  );
}
