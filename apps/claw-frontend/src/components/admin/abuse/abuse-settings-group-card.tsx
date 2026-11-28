'use client';

import { AbuseKillSwitch } from '@/components/admin/abuse/abuse-kill-switch';
import { AbuseSettingInput } from '@/components/admin/abuse/abuse-setting-input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AbuseSettingKind } from '@/enums/abuse-setting-kind.enum';
import type { AbuseSettingsGroupCardProps } from '@/types/admin-abuse.types';

/** One card of the Abuse protection page (the kill switch, the triggers, the ladder, the records). */
export function AbuseSettingsGroupCard({
  group,
  values,
  errors,
  disabled,
  onChange,
  t,
}: AbuseSettingsGroupCardProps): React.ReactElement {
  return (
    <Card data-testid={`abuse-group-${group.definition.group}`}>
      <CardHeader>
        <CardTitle className="text-base">{t(group.definition.titleKey)}</CardTitle>
        <CardDescription>{t(group.definition.descriptionKey)}</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {group.fields.map((field) =>
          field.kind === AbuseSettingKind.SWITCH ? (
            <AbuseKillSwitch
              key={field.key}
              field={field}
              value={values[field.key]}
              disabled={disabled}
              onChange={onChange}
              t={t}
            />
          ) : (
            <AbuseSettingInput
              key={field.key}
              field={field}
              value={values[field.key]}
              error={errors[field.key]}
              disabled={disabled}
              onChange={onChange}
              t={t}
            />
          ),
        )}
      </CardContent>
    </Card>
  );
}
