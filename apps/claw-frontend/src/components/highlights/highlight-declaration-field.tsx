import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HighlightDeclarationAnswer } from '@/enums/highlight.enum';
import type { HighlightDeclarationFieldProps } from '@/types/highlight-component.types';

/** One YouTube declaration. It starts unanswered: there is no default. */
export function HighlightDeclarationField({
  id,
  label,
  value,
  onChange,
  t,
}: HighlightDeclarationFieldProps): React.ReactElement {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Select
        name={id}
        value={value ?? ''}
        onValueChange={(next) =>
          onChange(
            next === HighlightDeclarationAnswer.YES
              ? HighlightDeclarationAnswer.YES
              : HighlightDeclarationAnswer.NO,
          )
        }
      >
        <SelectTrigger id={id}>
          <SelectValue placeholder={t('highlights.publish.answerPlaceholder')} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={HighlightDeclarationAnswer.YES}>{t('common.yes')}</SelectItem>
          <SelectItem value={HighlightDeclarationAnswer.NO}>{t('common.no')}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
