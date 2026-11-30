import type { ReactElement } from 'react';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FEATURE_ACCESS_STATE_LABEL_KEYS,
  FEATURE_ACCESS_STATES,
} from '@/constants/feature-access.constants';
import type { FeatureAccessSelectProps } from '@/types/feature-access.types';
import { toFeatureAccessState } from '@/utilities/feature-access.utility';

/** One plan's state of one feature: enabled, locked with an upgrade offer, or hidden. */
export function FeatureAccessSelect({
  id,
  label,
  value,
  onChange,
  disabled,
  t,
}: FeatureAccessSelectProps): ReactElement {
  return (
    <div className="grid grid-cols-1 gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Select
        value={value}
        disabled={disabled === true}
        onValueChange={(next) => onChange(toFeatureAccessState(next, value))}
      >
        <SelectTrigger id={id} className="touch:min-h-11">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {FEATURE_ACCESS_STATES.map((state) => (
            <SelectItem key={state} value={state}>
              {t(FEATURE_ACCESS_STATE_LABEL_KEYS[state])}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
