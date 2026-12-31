import type { ReactElement } from 'react';

import { useRegistrySettingText } from '@/hooks/admin/use-registry-setting-text';
import { useTranslation } from '@/lib/i18n';
import type { RegistrySettingFactsProps } from '@/types/registry-settings-ui.types';
import { registryValueWithUnit } from '@/utilities/registry-setting-unit-plural.utility';
import { formatRegistrySettingValue } from '@/utilities/registry-settings-display.utility';

/** Value, default, the range the server allows, and the version an edit will be checked against. */
export function RegistrySettingFacts({ setting, t }: RegistrySettingFactsProps): ReactElement {
  const { unit: unitLabel } = useRegistrySettingText(setting);
  const { locale } = useTranslation();
  // Only a number takes its unit: a switch already reads "On" / "Off", and a model id is a name.
  const withUnit = (value: NonNullable<typeof setting.default>): string =>
    registryValueWithUnit(
      formatRegistrySettingValue(value, t),
      value,
      setting.unit,
      unitLabel,
      locale,
    );
  const hasRange = setting.min !== null || setting.max !== null;
  return (
    <dl className="text-muted-foreground grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
      <div className="flex gap-1">
        <dt>{t('registrySettings.fact.value')}</dt>
        <dd className="text-foreground font-medium break-all" data-testid="registry-setting-value">
          <bdi dir="auto">
            {setting.redacted === true
              ? t('registrySettings.fact.hidden')
              : withUnit(setting.value)}
          </bdi>
        </dd>
      </div>
      {setting.default === null ? null : (
        <div className="flex gap-1">
          <dt>{t('registrySettings.fact.default')}</dt>
          <dd className="break-all">
            <bdi dir="auto">{withUnit(setting.default)}</bdi>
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
