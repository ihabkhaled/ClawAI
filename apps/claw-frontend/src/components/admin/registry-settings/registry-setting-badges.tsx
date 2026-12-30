import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import {
  REGISTRY_SETTING_APPLIES_AT_KEYS,
  REGISTRY_SETTING_DANGER_BADGE,
  REGISTRY_SETTING_DANGER_KEYS,
} from '@/constants/registry-settings.constants';
import { BadgeVariant } from '@/enums/badge-variant.enum';
import { RegistrySettingAppliesAt } from '@/enums/registry-setting.enum';
import type { RegistrySettingBadgesProps } from '@/types/registry-settings-ui.types';

/** The row's labels: danger tier, default or custom, when a change applies, and an orphan row. */
export function RegistrySettingBadges({ setting, t }: RegistrySettingBadgesProps): ReactElement {
  const dangerVariant = REGISTRY_SETTING_DANGER_BADGE[setting.danger];
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {dangerVariant === null ? null : (
        <Badge variant={dangerVariant} data-testid="registry-setting-danger">
          {t(REGISTRY_SETTING_DANGER_KEYS[setting.danger])}
        </Badge>
      )}
      {setting.redacted === true ? null : (
        <Badge variant={setting.isDefault ? BadgeVariant.OUTLINE : BadgeVariant.DEFAULT}>
          {setting.isDefault
            ? t('registrySettings.badge.default')
            : t('registrySettings.badge.custom')}
        </Badge>
      )}
      {setting.appliesAt === RegistrySettingAppliesAt.NextRun ? (
        <Badge variant={BadgeVariant.OUTLINE}>
          {t(REGISTRY_SETTING_APPLIES_AT_KEYS[setting.appliesAt])}
        </Badge>
      ) : null}
      {setting.orphan ? (
        <Badge variant={BadgeVariant.DESTRUCTIVE}>{t('registrySettings.badge.orphan')}</Badge>
      ) : null}
    </div>
  );
}
