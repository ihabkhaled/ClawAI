import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HIGHLIGHT_TIKTOK_INTERACTIONS } from '@/constants/highlight-tiktok.constants';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightTiktokSectionProps } from '@/types/highlight-tiktok.types';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';

/** Who can watch (no default) and what viewers may do (nothing ticked). */
export function HighlightTiktokPostSettings({
  dialog,
}: HighlightTiktokSectionProps): React.ReactElement | null {
  const { t, creator, form } = dialog;
  if (creator === null) {
    return null;
  }
  const branded = form.disclosure.isOn && form.disclosure.brandedContent;
  return (
    <div className="flex flex-col gap-3">
      <div className="space-y-1">
        <label htmlFor="highlight-tiktok-privacy" className="text-sm font-medium">
          {t('highlights.tiktok.privacyLabel')}
        </label>
        <Select
          name="highlight-tiktok-privacy"
          value={form.privacy ?? ''}
          onValueChange={(value) => {
            const next = dialog.privacyChoices.find((choice) => choice.value === value);
            if (next !== undefined) {
              dialog.setPrivacy(next.value);
            }
          }}
        >
          <SelectTrigger id="highlight-tiktok-privacy">
            <SelectValue placeholder={t('highlights.tiktok.privacyPlaceholder')} />
          </SelectTrigger>
          <SelectContent>
            {dialog.privacyChoices.map((choice) => (
              <SelectItem key={choice.value} value={choice.value} disabled={choice.isDisabled}>
                {t(highlightEnumKey(HighlightEnumSection.TIKTOK_PRIVACY, choice.value))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {creator.onlyPrivateAllowed ? (
          <p className="text-muted-foreground text-xs">{t('highlights.tiktok.unauditedNote')}</p>
        ) : null}
        {branded ? (
          <p className="text-muted-foreground text-xs">
            {t('highlights.tiktok.brandedPrivateNote')}
          </p>
        ) : null}
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t('highlights.tiktok.interactionsTitle')}</legend>
        {HIGHLIGHT_TIKTOK_INTERACTIONS.map((item) => {
          const isDisabled = creator[item.disabledBy];
          const id = `highlight-tiktok-${item.key}`;
          return (
            <div key={item.key} className="flex items-center gap-2">
              <Checkbox
                id={id}
                checked={!isDisabled && form.interactions[item.key]}
                disabled={isDisabled}
                onCheckedChange={(next) => dialog.setInteraction(item.key, next === true)}
              />
              <label
                htmlFor={id}
                className={isDisabled ? 'text-muted-foreground text-sm' : 'text-sm'}
              >
                {t(item.labelKey)}
                {isDisabled ? ` (${t('highlights.tiktok.interactionDisabled')})` : null}
              </label>
            </div>
          );
        })}
      </fieldset>
    </div>
  );
}
