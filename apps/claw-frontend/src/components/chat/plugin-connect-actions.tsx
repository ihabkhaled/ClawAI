'use client';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import type { PluginConnectActionsProps } from '@/types/plugin-connect.types';
import { formatCountdown } from '@/utilities/plugin-connect.utility';

/** The three answers of the connect card and the time left. An answer the server does not allow is not drawn. */
export function PluginConnectActions({
  card,
  busy,
  remaining,
  declineRef,
  onConnect,
  onNotNow,
  onNeverSuggest,
}: PluginConnectActionsProps): React.ReactElement {
  const { t } = useTranslation();
  const { name, options } = card.request;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={onConnect}>
          {t('pluginConnect.card.connect', { value: name })}
        </Button>
        {options?.notNow === false ? null : (
          <Button
            ref={declineRef}
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={onNotNow}
          >
            {t('pluginConnect.card.notNow')}
          </Button>
        )}
        {options?.neverSuggest === false ? null : (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onNeverSuggest}>
            {t('pluginConnect.card.neverSuggest', { value: name })}
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        {t('pluginConnect.card.timeLeft', { value: formatCountdown(remaining) })}
      </p>
    </div>
  );
}
