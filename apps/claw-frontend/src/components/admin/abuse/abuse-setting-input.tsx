'use client';

import { Input } from '@/components/ui/input';
import {
  ABUSE_DEFAULT_AND_RANGE_KEY,
  ABUSE_DEFAULT_PLACEHOLDER_KEY,
} from '@/constants/admin-abuse-settings.constants';
import type { AbuseSettingInputProps } from '@/types/admin-abuse.types';

/**
 * One whole-number setting. An empty box means "use the default", so the placeholder shows the
 * default, and the line under the box always states it with the range the server accepts: the
 * service reads anything outside that range as the default without saying so.
 */
export function AbuseSettingInput({
  field,
  value,
  error,
  disabled,
  onChange,
  t,
}: AbuseSettingInputProps): React.ReactElement {
  const inputId = `abuse-setting-${field.key}`;
  const helpId = `${inputId}-help`;
  const rangeId = `${inputId}-range`;
  const errorId = `${inputId}-error`;
  const describedBy = [
    field.helpKey === null ? '' : helpId,
    rangeId,
    error === undefined ? '' : errorId,
  ]
    .filter((id) => id.length > 0)
    .join(' ');

  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={inputId} className="text-sm leading-none font-medium">
        {t(field.labelKey)}
      </label>
      <Input
        id={inputId}
        value={value}
        inputMode="numeric"
        autoComplete="off"
        placeholder={t(ABUSE_DEFAULT_PLACEHOLDER_KEY, { value: field.defaultValue })}
        disabled={disabled}
        error={error !== undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(field.key, event.target.value)}
      />
      {field.helpKey === null ? null : (
        <p id={helpId} className="text-muted-foreground text-xs">
          {t(field.helpKey)}
        </p>
      )}
      <p id={rangeId} className="text-muted-foreground text-xs">
        {t(ABUSE_DEFAULT_AND_RANGE_KEY, {
          value: field.defaultValue,
          min: field.min ?? 0,
          max: field.max ?? 0,
        })}
      </p>
      {error === undefined ? null : (
        <p id={errorId} className="text-destructive text-xs">
          {t(error.key, error.params)}
        </p>
      )}
    </div>
  );
}
