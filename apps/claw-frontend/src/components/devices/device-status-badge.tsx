import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import { DeviceStatus } from '@/enums';
import type { DeviceStatusBadgeProps } from '@/types/device-component.types';

export function DeviceStatusBadge({ status, t }: DeviceStatusBadgeProps): ReactElement {
  if (status === DeviceStatus.ACTIVE) {
    return <Badge variant="default">{t('settings.devices.statusActive')}</Badge>;
  }
  return <Badge variant="destructive">{t('settings.devices.statusRevoked')}</Badge>;
}
