'use client';

import { CheckCircle2, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { PluginConnectPhase } from '@/enums/plugin-connect-request.enum';
import { useTranslation } from '@/lib/i18n';
import type { PluginConnectProgressProps } from '@/types/plugin-connect.types';

/**
 * What the card says once the user pressed Connect: the tab is opening, the sign-in is waiting
 * in its own tab, or it is done and the answer goes on. Spoken to screen readers as a status.
 */
export function PluginConnectProgress({
  phase,
  name,
  authorizeUrl,
  busy,
  onNotNow,
}: PluginConnectProgressProps): React.ReactElement {
  const { t } = useTranslation();
  const done = phase === PluginConnectPhase.Connected || phase === PluginConnectPhase.Finished;
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2">
      <p className="flex items-center gap-2">
        {done ? (
          <CheckCircle2 className="text-success h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
        )}
        <span>
          {phase === PluginConnectPhase.Opening ? t('pluginConnect.card.opening') : null}
          {phase === PluginConnectPhase.Waiting
            ? t('pluginConnect.card.waiting', { value: name })
            : null}
          {phase === PluginConnectPhase.Connected
            ? t('pluginConnect.card.connected', { value: name })
            : null}
          {phase === PluginConnectPhase.Finished ? t('pluginConnect.card.finished') : null}
        </span>
      </p>
      {phase === PluginConnectPhase.Waiting ? (
        <div className="flex flex-wrap items-center gap-2">
          {authorizeUrl === null ? null : (
            <Button asChild size="sm" variant="outline">
              <a href={authorizeUrl} target="_blank" rel="noopener noreferrer">
                {t('pluginConnect.card.openAgain')}
              </a>
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onNotNow}>
            {t('pluginConnect.card.cancel')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
