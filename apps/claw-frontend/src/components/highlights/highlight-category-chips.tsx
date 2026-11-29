import { Button } from '@/components/ui/button';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';
import { toggleHighlightItem } from '@/utilities/highlight-list.utility';

/** The kinds of moment wanted, grouped by pack. Each chip is a toggle button. */
export function HighlightCategoryChips({ wizard }: HighlightWizardStepProps): React.ReactElement {
  const { t, form, patch } = wizard;
  const packs = wizard.config.config?.categoryPacks ?? [];
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-medium">{t('highlights.wizard.categoriesLabel')}</legend>
      <p className="text-muted-foreground text-xs">{t('highlights.wizard.categoriesHint')}</p>
      {packs.map((group) => (
        <div
          key={group.pack}
          role="group"
          aria-label={t(highlightEnumKey(HighlightEnumSection.PACKS, group.pack))}
        >
          <p className="text-muted-foreground mb-1 text-xs font-semibold">
            {t(highlightEnumKey(HighlightEnumSection.PACKS, group.pack))}
          </p>
          <div className="flex flex-wrap gap-2">
            {group.categories.map((category) => {
              const isChosen = form.categories.includes(category);
              return (
                <Button
                  key={category}
                  size="sm"
                  variant={isChosen ? 'default' : 'outline'}
                  className="touch:min-h-11"
                  aria-pressed={isChosen}
                  onClick={() =>
                    patch({ categories: toggleHighlightItem(form.categories, category) })
                  }
                >
                  {t(highlightEnumKey(HighlightEnumSection.CATEGORIES, category))}
                </Button>
              );
            })}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
