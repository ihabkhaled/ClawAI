'use client';

import { Input } from '@/components/ui/input';
import type { ResearchTemplateTextFieldProps } from '@/types/research-provider-template.types';

/** A labelled text box of the template edit form. Numbers and addresses read left to right in every language. */
export function ResearchTemplateTextField({
  id,
  label,
  value,
  disabled,
  ltr = false,
  onChange,
}: ResearchTemplateTextFieldProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input
        id={id}
        dir={ltr ? 'ltr' : undefined}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
