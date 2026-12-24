import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ADMIN_PLUGINS_OAUTH_APPS_ROUTE } from '@/constants/plugin-connections.constants';
import { usePluginConnectionCard } from '@/hooks/plugins/use-plugin-connection-card';
import type { PluginConnectionCardProps } from '@/types/plugin-connections.types';
import { categoryLabel } from '@/utilities/plugins.utility';

import { PluginConnectionTools } from './plugin-connection-tools';
import { PluginIcon } from './plugin-icon';

/**
 * One platform: its state, the account it is connected to, Connect or Disconnect, and, when it
 * is connected, what each tool may do. The state belongs to the signed-in user only.
 */
export function PluginConnectionCard({
  connection,
  isAdmin,
  t,
}: PluginConnectionCardProps): React.ReactElement {
  const card = usePluginConnectionCard(connection);
  const busy = card.isConnecting || card.isDisconnecting;
  const setupBlocked = connection.needsAdminSetup;
  return (
    <Card className="h-full" data-testid="plugin-connection-card">
      <CardContent className="flex h-full flex-col gap-3 p-4">
        <div className="flex items-start gap-3">
          <span className="bg-muted flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
            <PluginIcon iconKey={connection.iconKey} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-semibold">{connection.name}</h3>
            <p className="text-muted-foreground truncate text-xs" dir="auto">
              {connection.connected && connection.accountLabel !== undefined
                ? t('pluginConnect.connections.signedInAs', { value: connection.accountLabel })
                : categoryLabel(t, connection.category)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {connection.connected ? (
            <Badge variant="success">{t('pluginConnect.connections.connected')}</Badge>
          ) : (
            <Badge variant="secondary">{t('pluginConnect.connections.notConnected')}</Badge>
          )}
          {setupBlocked ? (
            <Badge variant="warning">{t('pluginConnect.connections.needsAdminSetup')}</Badge>
          ) : null}
          <Badge variant="outline">{categoryLabel(t, connection.category)}</Badge>
        </div>

        {setupBlocked && isAdmin ? (
          <Link href={ADMIN_PLUGINS_OAUTH_APPS_ROUTE} className="text-primary text-sm underline">
            {t('pluginConnect.connections.setUpApp')}
          </Link>
        ) : null}

        {connection.connected && connection.tools.length > 0 ? (
          <details className="group">
            <summary className="focus-visible:ring-ring cursor-pointer rounded text-sm font-medium focus-visible:ring-2 focus-visible:outline-none">
              {t('pluginConnect.connections.toolsSummary', { value: connection.tools.length })}
            </summary>
            <div className="mt-2">
              <PluginConnectionTools
                tools={connection.tools}
                disabled={card.isSettingPermission}
                onChange={card.setPermission}
                t={t}
              />
            </div>
          </details>
        ) : null}

        {card.signInUrl !== null && !connection.connected ? (
          <p role="status" className="text-muted-foreground text-xs">
            {t('pluginConnect.connections.signInOpened')}{' '}
            <a
              href={card.signInUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline"
            >
              {t('pluginConnect.card.openAgain')}
            </a>
          </p>
        ) : null}
        {card.detailHref === null ? null : (
          <Link href={card.detailHref} className="text-primary text-sm underline">
            {t('pluginConnect.connections.finishOnPage')}
          </Link>
        )}
        {card.errorKey === null ? null : (
          <p role="alert" className="text-destructive text-xs">
            {t(card.errorKey)}
          </p>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2">
          {connection.connected ? null : (
            <Button
              type="button"
              size="sm"
              disabled={busy || setupBlocked}
              aria-label={t('pluginConnect.connections.connectTo', { value: connection.name })}
              onClick={card.connect}
            >
              {card.isConnecting
                ? t('pluginsOAuth.starting')
                : t('pluginConnect.connections.connect')}
            </Button>
          )}
          {connection.connected && !card.confirmingDisconnect ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={t('pluginConnect.connections.disconnectFrom', { value: connection.name })}
              onClick={card.askDisconnect}
            >
              {t('pluginConnect.connections.disconnect')}
            </Button>
          ) : null}
          {connection.connected && card.confirmingDisconnect ? (
            <div
              role="group"
              aria-label={t('pluginConnect.connections.disconnectTitle')}
              className="flex flex-col gap-2"
            >
              <p className="text-sm">
                {t('pluginConnect.connections.disconnectBody', { value: connection.name })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={card.isDisconnecting}
                  onClick={card.disconnect}
                >
                  {t('pluginConnect.connections.disconnectYes')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={card.isDisconnecting}
                  onClick={card.cancelDisconnect}
                >
                  {t('pluginConnect.connections.cancel')}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
