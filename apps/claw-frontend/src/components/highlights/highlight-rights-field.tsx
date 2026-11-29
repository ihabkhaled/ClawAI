import { Checkbox } from '@/components/ui/checkbox';
import type { HighlightRightsFieldProps } from '@/types/highlight-component.types';

/** The rights attestation. Always starts unticked and is never saved in the draft. */
export function HighlightRightsField({
  id,
  checked,
  onChange,
  t,
}: HighlightRightsFieldProps): React.ReactElement {
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={(next) => onChange(next === true)}
          aria-describedby={`${id}-hint`}
        />
        <label htmlFor={id} className="text-sm">
          {t('highlights.publish.rightsLabel')}
        </label>
      </div>
      <p id={`${id}-hint`} className="text-muted-foreground text-xs">
        {t('highlights.publish.rightsHint')}
      </p>
    </div>
  );
}
