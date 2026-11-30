import type { ReactElement } from 'react';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { RoleSelectProps } from '@/types/component.types';

/** Built-in and assignable custom roles, by `enum:` / `role:` value. */
export function RoleSelect({
  id,
  label,
  value,
  options,
  onChange,
  disabled,
  className,
  t,
}: RoleSelectProps): ReactElement {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled === true}>
      <SelectTrigger id={id} aria-label={label} className={cn('touch:min-h-11', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.isDisabled}>
            {option.labelKey === null ? <bdi>{option.name}</bdi> : t(option.labelKey)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
