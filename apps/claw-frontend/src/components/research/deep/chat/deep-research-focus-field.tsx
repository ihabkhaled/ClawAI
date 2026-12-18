import { Textarea } from '@/components/ui/textarea';
import { DEEP_RESEARCH_FOCUS_MAX } from '@/constants/deep-research.constants';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchFocusFieldProps } from '@/types/deep-research-chat.types';
import { textFieldDirection } from '@/utilities/text-direction.utility';

/**
 * The optional "focus" of a Deep research send, shown under the entry once it is picked. Same words and
 * the same cap as the Deep research page's form. Keys typed here never reach the menu's own key handling.
 */
export function DeepResearchFocusField({
  value,
  disabled,
  onChange,
}: DeepResearchFocusFieldProps): React.ReactElement {
  const { t } = useTranslation();
  return (
    <label
      htmlFor="deep-chat-focus"
      className="flex min-w-0 flex-col gap-1 border-t px-2 pt-2 text-xs font-medium"
    >
      {t('deepResearchJobs.form.focus')}
      <Textarea
        id="deep-chat-focus"
        name="deep-chat-focus"
        rows={2}
        maxLength={DEEP_RESEARCH_FOCUS_MAX}
        disabled={disabled}
        dir={textFieldDirection(value)}
        value={value}
        placeholder={t('deepResearchJobs.form.focusPlaceholder')}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.stopPropagation()}
        data-testid="deep-research-focus"
      />
      <span className="text-muted-foreground font-normal">
        {t('deepResearchJobs.form.focusHint')}
      </span>
    </label>
  );
}
