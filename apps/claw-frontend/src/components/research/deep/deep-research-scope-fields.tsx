import {
  DEEP_RESEARCH_LANGUAGES,
  DeepResearchDateScope,
  DeepResearchLanguageScope,
} from '@claw/shared-types';

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DEEP_RESEARCH_DATE_SCOPE_KEYS,
  DEEP_RESEARCH_LANGUAGE_SCOPE_KEYS,
} from '@/constants/deep-research.constants';
import type { DeepResearchScopeFieldsProps } from '@/types/deep-research.types';
import {
  languageShortfallOf,
  researchLanguageName,
} from '@/utilities/deep-research-languages.utility';

/** The collapsed advanced choices: which languages are searched and which publication dates. */
export function DeepResearchScopeFields({
  t,
  locale,
  draft,
  onChange,
  searches,
}: DeepResearchScopeFieldsProps): React.ReactElement {
  const shortfall = languageShortfallOf(draft, searches);
  return (
    <details className="rounded-md border p-3" data-testid="deep-scope">
      <summary className="cursor-pointer text-sm font-medium">
        {t('deepResearch.scope.advanced')}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('deepResearch.scope.languages')}
          <Select
            value={draft.languageScope}
            onValueChange={(value) => {
              const found = DEEP_RESEARCH_LANGUAGE_SCOPE_KEYS.find(([scope]) => scope === value);
              if (found !== undefined) {
                onChange({ languageScope: found[0] });
              }
            }}
          >
            <SelectTrigger className="max-w-xs" data-testid="deep-language-scope">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEEP_RESEARCH_LANGUAGE_SCOPE_KEYS.map(([scope, key]) => (
                <SelectItem key={scope} value={scope}>
                  {t(key, { count: DEEP_RESEARCH_LANGUAGES.length })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-muted-foreground text-xs font-normal">
            {t('deepResearch.scope.languagesHint')}
          </span>
        </label>
        {draft.languageScope === DeepResearchLanguageScope.CHOSEN ? (
          <fieldset className="grid max-h-48 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
            <legend className="sr-only">{t('deepResearch.scope.languageChosen')}</legend>
            {DEEP_RESEARCH_LANGUAGES.map((tag) => (
              <label key={tag} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={draft.researchLanguages.includes(tag)}
                  onCheckedChange={(checked) =>
                    onChange({
                      researchLanguages:
                        checked === true
                          ? [...draft.researchLanguages, tag]
                          : draft.researchLanguages.filter((entry) => entry !== tag),
                    })
                  }
                />
                {researchLanguageName(tag, locale)}
              </label>
            ))}
          </fieldset>
        ) : null}
        {shortfall === null ? null : (
          <p role="status" className="text-sm" data-testid="deep-language-shortfall">
            {t('deepResearch.scope.languagesShortfall', shortfall)}
          </p>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('deepResearch.scope.dates')}
          <Select
            value={draft.dateScope}
            onValueChange={(value) => {
              const found = DEEP_RESEARCH_DATE_SCOPE_KEYS.find(([scope]) => scope === value);
              if (found !== undefined) {
                onChange({ dateScope: found[0] });
              }
            }}
          >
            <SelectTrigger className="max-w-xs" data-testid="deep-date-scope">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEEP_RESEARCH_DATE_SCOPE_KEYS.map(([scope, key]) => (
                <SelectItem key={scope} value={scope}>
                  {t(key)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        {draft.dateScope === DeepResearchDateScope.CUSTOM ? (
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-sm">
              {t('deepResearch.scope.from')}
              <Input
                type="date"
                dir="ltr"
                value={draft.dateFrom}
                onChange={(event) => onChange({ dateFrom: event.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t('deepResearch.scope.to')}
              <Input
                type="date"
                dir="ltr"
                value={draft.dateTo}
                onChange={(event) => onChange({ dateTo: event.target.value })}
              />
            </label>
          </div>
        ) : null}
      </div>
    </details>
  );
}
