'use client';

import { Switch } from '@/components/ui/switch';
import {
  ABUSE_SWITCH_OFF,
  ABUSE_SWITCH_ON,
  ABUSE_SWITCH_STATE_KEYS,
} from '@/constants/admin-abuse-settings.constants';
import type { AbuseKillSwitchProps } from '@/types/admin-abuse.types';
import { isAbuseSwitchOn } from '@/utilities/admin-abuse-settings.utility';

/**
 * The master switch of automatic suspension, first on the page. Off still records every signal and
 * suspends nobody, so the line under it says which of the two states is in force right now.
 */
export function AbuseKillSwitch({
  field,
  value,
  disabled,
  onChange,
  t,
}: AbuseKillSwitchProps): React.ReactElement {
  const isOn = isAbuseSwitchOn(value);
  const inputId = `abuse-setting-${field.key}`;
  return (
    <div className="flex min-w-0 items-center justify-between gap-4 md:col-span-2">
      <div className="min-w-0 space-y-1">
        <span className="text-sm leading-none font-medium">{t(field.labelKey)}</span>
        <p
          className="text-muted-foreground text-xs"
          data-testid="abuse-switch-state"
          data-state={isOn ? ABUSE_SWITCH_ON : ABUSE_SWITCH_OFF}
        >
          {t(isOn ? ABUSE_SWITCH_STATE_KEYS.on : ABUSE_SWITCH_STATE_KEYS.off)}
        </p>
      </div>
      <Switch
        id={inputId}
        aria-label={t(field.labelKey)}
        checked={isOn}
        disabled={disabled}
        onCheckedChange={(next) => onChange(field.key, next ? ABUSE_SWITCH_ON : ABUSE_SWITCH_OFF)}
      />
    </div>
  );
}
