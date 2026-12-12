import type { ReactElement } from 'react';

import type { RegistrySettingFactsProps } from '@/types/registry-settings-ui.types';
import { formatRegistrySettingValue } from '@/utilities/registry-settings-display.utility';

/** Value, default, the range the server allows, and the version an edit will be checked against. */
export function RegistrySettingFacts({ setting, t }: RegistrySettingFactsProps): ReactElement {
  const unit = setting.unit === '' ? '' : ` ${setting.unit}`;
  const hasRange = setting.min !== null || setting.max !== null;
  return (
    <dl className="text-muted-foreground grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
      <div className="flex gap-1">
        <dt>{t('registrySettings.fact.value')}</dt>
        <dd className="text-foreground font-medium break-all" data-testid="registry-setting-value">
          {formatRegistrySettingValue(setting.value, t)}
          {unit}
        </dd>
      </div>
      {setting.default === null ? null : (
        <div className="flex gap-1">
          <dt>{t('registrySettings.fact.default')}</dt>
          <dd className="break-all">
            {formatRegistrySettingValue(setting.default, t)}
            {unit}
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
