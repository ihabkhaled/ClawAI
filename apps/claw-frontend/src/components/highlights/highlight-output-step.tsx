import { HighlightAspect } from '@claw/shared-types';

import { HighlightCategoryChips } from '@/components/highlights/highlight-category-chips';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS } from '@/constants/highlight.constants';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import {
  highlightEnumKey,
  highlightLanguageName,
  toHighlightLocale,
} from '@/utilities/highlight-format.utility';
import {
  isHighlightClipCountValid,
  isHighlightClipLengthValid,
} from '@/utilities/highlight-wizard.utility';
import { textFieldDirection } from '@/utilities/text-direction.utility';

/** Step 3: how many clips, how long, which moments, which shape and which language. */
export function HighlightOutputStep({
  wizard,
}: HighlightWizardStepProps): React.ReactElement | null {
  const { t, form, patch } = wizard;
  const config = wizard.config.config;
  if (config === null) {
    return null;
  }
  const { limits } = config;
  const isCountValid = isHighlightClipCountValid(form.clipCount, limits);
  const isLengthValid = isHighlightClipLengthValid(
    form.clipMinSeconds,
    form.clipMaxSeconds,
    limits,
  );
  const lengthRange = {
    min: Math.round(limits.minClipMs / 1000),
    max: Math.round(limits.maxClipMs / 1000),
  };
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor="highlight-clip-count" className="text-sm font-medium">
            {t('highlights.wizard.clipCountLabel')}
          </label>
          <Input
            id="highlight-clip-count"
            name="highlight-clip-count"
            type="number"
            inputMode="numeric"
            min={1}
            max={limits.maxClips}
            value={form.clipCount}
            error={!isCountValid}
            aria-describedby="highlight-clip-count-hint"
            onChange={(event) => patch({ clipCount: event.target.value })}
          />
          <p
            id="highlight-clip-count-hint"
            className={isCountValid ? 'text-muted-foreground text-xs' : 'text-destructive text-xs'}
          >
            {isCountValid
              ? t('highlights.wizard.clipCountHint', { max: limits.maxClips })
              : t('highlights.wizard.invalidClipCount', { max: limits.maxClips })}
          </p>
        </div>
        <div className="space-y-1">
          <label htmlFor="highlight-clip-min" className="text-sm font-medium">
            {t('highlights.wizard.clipMinLabel')}
          </label>
          <Input
            id="highlight-clip-min"
            name="highlight-clip-min"
            type="number"
            inputMode="numeric"
            value={form.clipMinSeconds}
            error={!isLengthValid}
            aria-describedby="highlight-clip-length-hint"
            onChange={(event) => patch({ clipMinSeconds: event.target.value })}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="highlight-clip-max" className="text-sm font-medium">
            {t('highlights.wizard.clipMaxLabel')}
          </label>
          <Input
            id="highlight-clip-max"
            name="highlight-clip-max"
            type="number"
            inputMode="numeric"
            value={form.clipMaxSeconds}
            error={!isLengthValid}
            aria-describedby="highlight-clip-length-hint"
            onChange={(event) => patch({ clipMaxSeconds: event.target.value })}
          />
        </div>
      </div>
      <p
        id="highlight-clip-length-hint"
        className={isLengthValid ? 'text-muted-foreground text-xs' : 'text-destructive text-xs'}
      >
        {isLengthValid
          ? t('highlights.wizard.clipLengthHint', lengthRange)
          : t('highlights.wizard.invalidClipLength', lengthRange)}
      </p>
      <HighlightCategoryChips wizard={wizard} />
      {form.categories.length === 0 ? (
        <p className="text-muted-foreground text-xs">{t('highlights.wizard.invalidCategories')}</p>
      ) : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2">
          <label htmlFor="highlight-aspect" className="text-sm font-medium">
            {t('highlights.wizard.aspectLabel')}
          </label>
          <Select
            name="highlight-aspect"
            value={form.aspect}
            onValueChange={(value) =>
              patch({
                aspect:
                  Object.values(HighlightAspect).find((aspect) => aspect === value) ?? form.aspect,
              })
            }
          >
            <SelectTrigger id="highlight-aspect">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.values(HighlightAspect).map((aspect) => (
                <SelectItem key={aspect} value={aspect}>
                  {t(highlightEnumKey(HighlightEnumSection.ASPECTS, aspect))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label htmlFor="highlight-language" className="text-sm font-medium">
            {t('highlights.wizard.languageLabel')}
          </label>
          <Select
            name="highlight-language"
            value={form.outputLanguage}
            onValueChange={(value) => patch({ outputLanguage: toHighlightLocale(value) })}
          >
            <SelectTrigger id="highlight-language" aria-describedby="highlight-language-hint">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {config.languages.map((language) => (
                <SelectItem key={language} value={language}>
                  {highlightLanguageName(language)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p id="highlight-language-hint" className="text-muted-foreground text-xs">
            {t('highlights.wizard.languageHint')}
          </p>
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor="highlight-style" className="text-sm font-medium">
            {t('highlights.wizard.styleLabel')}
          </label>
          <Textarea
            id="highlight-style"
            name="highlight-style"
            dir={textFieldDirection(form.styleInstructions)}
            maxLength={HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS}
            value={form.styleInstructions}
            placeholder={t('highlights.wizard.stylePlaceholder')}
            aria-describedby="highlight-style-hint highlight-style-count"
            onChange={(event) => patch({ styleInstructions: event.target.value })}
          />
          <div className="text-muted-foreground flex items-start justify-between gap-3 text-xs">
            <p id="highlight-style-hint">{t('highlights.wizard.styleHint')}</p>
            <p id="highlight-style-count" dir="ltr" className="shrink-0">
              {`${String(form.styleInstructions.length)} / ${String(HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS)}`}
            </p>
          </div>
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor="highlight-note" className="text-sm font-medium">
          {t('highlights.wizard.noteLabel')}
        </label>
        <Textarea
          id="highlight-note"
          name="highlight-note"
          dir={textFieldDirection(form.userNote)}
          maxLength={limits.userNoteMaxChars}
          value={form.userNote}
          placeholder={t('highlights.wizard.notePlaceholder')}
          onChange={(event) => patch({ userNote: event.target.value })}
        />
        <p dir="ltr" className="text-muted-foreground text-end text-xs">
          {`${String(form.userNote.length)} / ${String(limits.userNoteMaxChars)}`}
        </p>
      </div>
    </div>
  );
}
