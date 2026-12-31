import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DeviceStatus } from '@/enums';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import type { DeviceDetailCardProps } from '@/types/device-component.types';
import { formatShortDateTime } from '@/utilities/format.utility';

import { DeviceStatusBadge } from './device-status-badge';

export function DeviceDetailCard({
  t,
  device,
  onRevoke,
  isRevoking,
}: DeviceDetailCardProps): ReactElement {
  const locale = useDisplayLocale();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>{device.name}</CardTitle>
        <DeviceStatusBadge status={device.status} t={t} />
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div>
          <span className="font-medium">ID: </span>
          <span className="text-muted-foreground font-mono text-xs">{device.id}</span>
        </div>
        <div>
          <span className="font-medium">{t('settings.devices.hostLabel')}: </span>
          {device.hostname}
        </div>
        <div>
          <span className="font-medium">OS: </span>
          {device.os} ({device.platform})
        </div>
        <div>
          <span className="font-medium">Agent: </span>v{device.agentVersion}
        </div>
        <div>
          <span className="font-medium">{t('settings.devices.scopesHeading')}: </span>
          {device.scopes.join(', ')}
        </div>
        <div>
          <span className="font-medium">
            {t('settings.devices.lastSeen', {
              time: device.lastSeenAt ? formatShortDateTime(device.lastSeenAt, locale) : '—',
            })}
          </span>
        </div>
        <div>
          <span className="font-medium">{t('settings.devices.sessionsLabel')}: </span>
          {device._count.sessions}
        </div>
        <div>
          <span className="font-medium">{t('settings.devices.refreshTokensLabel')}: </span>
          {device._count.refreshTokens}
        </div>
        {device.status === DeviceStatus.REVOKED ? (
          <div className="border-destructive bg-destructive/10 text-destructive mt-4 rounded-md border p-3 text-sm">
            {t('settings.devices.revokedBanner')}: {device.revokeReason ?? '—'}
          </div>
        ) : null}
      </CardContent>
      {device.status === DeviceStatus.ACTIVE ? (
        <CardFooter>
          <Button variant="destructive" onClick={onRevoke} disabled={isRevoking}>
            {t('settings.devices.revoke')}
          </Button>
        </CardFooter>
      ) : null}
    </Card>
  );
}
