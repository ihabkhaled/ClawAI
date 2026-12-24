'use client';

import { Link2 } from 'lucide-react';
import { useId } from 'react';

import { PluginConnectActions } from '@/components/chat/plugin-connect-actions';
import { PluginConnectProgress } from '@/components/chat/plugin-connect-progress';
import { PluginIcon } from '@/components/plugins/plugin-icon';
import { PluginConnectPhase } from '@/enums/plugin-connect-request.enum';
import { usePluginConnectCard } from '@/hooks/plugins/use-plugin-connect-card';
import { useTranslation } from '@/lib/i18n';
import type { PluginConnectCardProps } from '@/types/plugin-connect.types';
import { connectReasonKey } from '@/utilities/plugin-connect.utility';

/**
 * "To do this, ClawAI needs <platform>": the turn is waiting. Same look and place as the consent
 * card. Connect opens the provider's own sign-in in a new tab and this card waits; when the
 * account is connected the same answer goes on with the platform's tools. Not now, or time
 * running out, and the answer is written without the platform and says so.
 */
export function PluginConnectCard({
  card,
  busy,
  onConnect,
  onDecline,
  onExpired,
}: PluginConnectCardProps): React.ReactElement {
  const { t } = useTranslation();
  const state = usePluginConnectCard({ card, onConnect, onDecline, onExpired });
  const { request, phase } = card;
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const detailId = `${baseId}-detail`;
  return (
    <div
      ref={state.rootRef}
      role="alertdialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={detailId}
      data-testid="plugin-connect-card"
      data-phase={phase}
      className="bg-card border-primary/40 flex w-full min-w-0 flex-col gap-3 rounded-lg border p-3 text-sm"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <PluginIcon iconKey={request.iconKey} className="h-4 w-4 shrink-0" />
        <h4 id={titleId} className="min-w-0 font-medium break-words">
          {t('pluginConnect.card.title', { value: request.name })}
        </h4>
      </div>
      <div id={detailId} className="flex min-w-0 flex-col gap-1">
        <p className="min-w-0 break-words">
          {t(connectReasonKey(request.reason), { value: request.name })}
        </p>
        <p className="text-muted-foreground text-xs">{t('pluginConnect.card.privacy')}</p>
      </div>
      {state.expired ? (
        <p role="status" className="dark:text-warning text-amber-800">
          {t('pluginConnect.card.expired', { value: request.name })}
        </p>
      ) : null}
      {!state.expired && phase !== PluginConnectPhase.Ask ? (
        <PluginConnectProgress
          phase={phase}
          name={request.name}
          authorizeUrl={card.authorizeUrl}
          busy={busy}
          onNotNow={state.notNow}
        />
      ) : null}
      {!state.expired && phase === PluginConnectPhase.Ask ? (
        <PluginConnectActions
          card={card}
          busy={busy}
          remaining={state.remaining}
          declineRef={state.declineRef}
          onConnect={state.connect}
          onNotNow={state.notNow}
          onNeverSuggest={state.neverSuggest}
        />
      ) : null}
      {card.failed ? (
        <p role="alert" className="text-destructive text-xs">
          {t('pluginConnect.card.error')}
        </p>
      ) : null}
    </div>
  );
}
