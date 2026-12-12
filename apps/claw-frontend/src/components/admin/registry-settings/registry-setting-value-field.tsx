import type { ReactElement } from 'react';

import { RegistrySettingModelField } from '@/components/admin/registry-settings/registry-setting-model-field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { RegistrySettingInputKind } from '@/enums/registry-setting.enum';
import type { RegistrySettingValueFieldProps } from '@/types/registry-settings-ui.types';
import { registryInputKind } from '@/utilities/registry-settings.utility';

/** The control a definition asks for: a switch, a list of its options, the model dropdown or a number box. */
export function RegistrySettingValueField({
  id,
  setting,
  draft,
  onChange,
  disabled,
  invalid,
  t,
}: RegistrySettingValueFieldProps): ReactElement {
  const kind = registryInputKind(setting);
  if (kind === RegistrySettingInputKind.Switch) {
    return (
      <Switch
        id={id}
        checked={draft === 'true'}
        onCheckedChange={(checked) => onChange(String(checked))}
        disabled={disabled}
        aria-label={setting.key}
      />
    );
  }
  if (kind === RegistrySettingInputKind.Choice) {
    return (
      <Select value={draft} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} aria-label={setting.key}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(setting.options ?? []).map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  if (kind === RegistrySettingInputKind.Model) {
    return (
      <RegistrySettingModelField id={id} value={draft} onChange={onChange} disabled={disabled} />
    );
  }
  if (kind === RegistrySettingInputKind.Number) {
    return (
      <Input
        id={id}
        value={draft}
        inputMode="decimal"
        autoComplete="off"
        error={invalid}
        disabled={disabled}
        aria-label={setting.key}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return <p className="text-muted-foreground text-sm">{t('registrySettings.unsupported')}</p>;
}
