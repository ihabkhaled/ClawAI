'use client';

import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ROUTES } from '@/constants/routes.constants';
import { usePlatformConnectionsAvailable } from '@/hooks/plugins/use-platform-connections-available';
import { useTranslation } from '@/lib/i18n';

/** Settings entry for the platforms ClawAI can connect to (GitHub, Slack, Google and the rest). */
export function PlatformConnectionsCard(): React.ReactElement | null {
  const { t } = useTranslation();
  const available = usePlatformConnectionsAvailable();
  if (!available) {
    return null;
  }
  return (
    <Card data-testid="settings-platform-connections">
      <CardHeader>
        <CardTitle className="text-lg">{t('pluginConnect.settings.title')}</CardTitle>
        <CardDescription>{t('pluginConnect.settings.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline" size="sm">
          <Link href={ROUTES.PLUGINS_CONNECTIONS}>{t('pluginConnect.settings.open')}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
