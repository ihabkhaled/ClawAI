import { HighlightVisibility } from '@claw/shared-types';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightPublicationVisibilityProps } from '@/types/highlight-component.types';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';
import { canChangeHighlightVisibility } from '@/utilities/highlight-publication.utility';

/** Who can see an upload: a choice until it starts, then plain text. */
export function HighlightPublicationVisibility({
  canChange,
  publication,
  onChange,
  t,
}: HighlightPublicationVisibilityProps): React.ReactElement {
  if (!canChange || !canChangeHighlightVisibility(publication)) {
    const visibility = t(highlightEnumKey(HighlightEnumSection.VISIBILITY, publication.visibility));
    return (
      <p className="text-muted-foreground text-xs">
        {publication.isAutomatic
          ? t('highlights.publication.automaticVisibility', { visibility })
          : visibility}
      </p>
    );
  }
  return (
    <Select
      name={`highlight-visibility-${publication.id}`}
      value={publication.visibility}
      onValueChange={(value) => {
        const next = Object.values(HighlightVisibility).find((item) => item === value);
        if (next !== undefined) {
          onChange(next);
        }
      }}
    >
      <SelectTrigger
        className="w-full sm:w-48"
        aria-label={t('highlights.publication.changeVisibility')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.values(HighlightVisibility).map((item) => (
          <SelectItem key={item} value={item}>
            {t(highlightEnumKey(HighlightEnumSection.VISIBILITY, item))}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
