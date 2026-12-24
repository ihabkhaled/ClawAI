import type { ReactElement } from 'react';

import { useRegistrySettingText } from '@/hooks/admin/use-registry-setting-text';
import type { RegistrySettingFactsProps } from '@/types/registry-settings-ui.types';
import { formatRegistrySettingValue } from '@/utilities/registry-settings-display.utility';

/** Value, default, the range the server allows, and the version an edit will be checked against. */
export function RegistrySettingFacts({ setting, t }: RegistrySettingFactsProps): ReactElement {
  const { unit: unitLabel } = useRegistrySettingText(setting);
  // A switch already reads "On" / "Off"; its unit ("on/off") would double it.
  const unit = unitLabel === '' || typeof setting.value === 'boolean' ? '' : ` ${unitLabel}`;
  const hasRange = setting.min !== null || setting.max !== null;
  return (
    <dl className="text-muted-foreground grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
      <div className="flex gap-1">
        <dt>{t('registrySettings.fact.value')}</dt>
        <dd className="text-foreground font-medium break-all" data-testid="registry-setting-value">
          <bdi dir="ltr">
            {formatRegistrySettingValue(setting.value, t)}
            {unit}
          </bdi>
        </dd>
      </div>
      {setting.default === null ? null : (
        <div className="flex gap-1">
          <dt>{t('registrySettings.fact.default')}</dt>
          <dd className="break-all">
            <bdi dir="ltr">
              {formatRegistrySettingValue(setting.default, t)}
              {unit}
            </bdi>
          </dd>
        </div>
      )}
      {hasRange ? (
        <div className="flex gap-1">
          <dt>{t('registrySettings.fact.range')}</dt>
          <dd>
            {t('registrySettings.fact.rangeValue', {
              min: String(setting.min ?? '-'),
              max: String(setting.max ?? '-'),
            })}
          </dd>
        </div>
      ) : null}
      <div className="flex gap-1">
        <dt>{t('registrySettings.fact.version')}</dt>
        <dd>{setting.version}</dd>
      </div>
    </dl>
  );
}
