'use client';

import { CheckCircle2, XCircle } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ROUTES } from '@/constants/routes.constants';
import { usePluginConnectedLanding } from '@/hooks/plugins/use-plugin-connected-landing';

/**
 * What the provider's last step shows. It has told the chat tab that opened it and is closing
 * itself; the plain sentences and the two links are for a browser that will not close it.
 */
export function PluginConnectedLanding(): React.ReactElement {
  const { t, platformName, connected } = usePluginConnectedLanding();
  const Icon = connected ? CheckCircle2 : XCircle;
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4 py-10">
      <Card>
        <CardContent
          role="status"
          aria-live="polite"
          data-testid="plugin-connected-landing"
          className="flex flex-col items-center gap-4 p-8 text-center"
        >
          <Icon
            className={connected ? 'text-success h-10 w-10' : 'text-destructive h-10 w-10'}
            aria-hidden="true"
          />
          <h1 className="text-xl font-semibold">
            {connected
              ? t('pluginConnect.landing.connectedTitle', { value: platformName ?? '' })
              : t('pluginConnect.landing.failedTitle')}
          </h1>
          <p className="text-muted-foreground text-sm">
            {connected
              ? t('pluginConnect.landing.closeHint')
              : t('pluginConnect.landing.failedHint')}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button asChild size="sm">
              <Link href={ROUTES.CHAT}>{t('pluginConnect.landing.backToChat')}</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={ROUTES.PLUGINS_CONNECTIONS}>{t('pluginConnect.landing.manage')}</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
