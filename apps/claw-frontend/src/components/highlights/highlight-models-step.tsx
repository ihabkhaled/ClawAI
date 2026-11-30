import { X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PARALLEL_MODEL_LIST_HEIGHT } from '@/constants/model-picker.constants';
import { Virtuoso } from '@/lib/virtuoso';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import { parallelModelRowKey } from '@/utilities/parallel-model-rows.utility';

/** Step 2: three to five AI models judge the video. The first one writes the titles. */
export function HighlightModelsStep({
  wizard,
}: HighlightWizardStepProps): React.ReactElement | null {
  const { t, models } = wizard;
  const limits = wizard.config.config?.limits;
  if (limits === undefined) {
    return null;
  }
  const total = models.groups.reduce((sum, group) => sum + group.models.length, 0);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-sm">
        {t('highlights.wizard.modelsHint', {
          min: limits.minModels,
          max: limits.maxModels,
          vision: limits.minVisionModels,
        })}
      </p>
      <p className="text-muted-foreground text-xs">{t('highlights.wizard.modelsLeadHint')}</p>
      <p className="text-sm" role="status">
        {t('highlights.wizard.modelsSelected', {
          count: models.selected.length,
          max: limits.maxModels,
        })}
        {' · '}
        {t('highlights.wizard.modelsVisionSelected', { count: models.visionCount })}
      </p>
      <ol className="flex flex-wrap gap-2">
        {models.selected.map((pick) => (
          <li key={`${pick.provider}:${pick.model}`}>
            <Button
              variant="secondary"
              size="sm"
              className="touch:min-h-11 max-w-full gap-1"
              onClick={() => models.remove(pick.provider, pick.model)}
              aria-label={t('highlights.wizard.modelsRemove', { model: pick.label })}
            >
              <bdi className="truncate">{pick.label}</bdi>
              <X className="h-3 w-3 shrink-0" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ol>
      {models.selected.length < limits.minModels ? (
        <p className="text-muted-foreground text-xs">
          {t('highlights.wizard.invalidModels', { min: limits.minModels })}
        </p>
      ) : null}
      <Input
        id="highlight-model-search"
        name="highlight-model-search"
        value={models.query}
        onChange={(event) => models.setQuery(event.target.value)}
        placeholder={t('highlights.wizard.modelsSearch')}
        aria-label={t('highlights.wizard.modelsSearch')}
      />
      {models.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('common.loading')}</p>
      ) : null}
      {models.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('highlights.wizard.modelsError')}</p>
          <Button variant="outline" size="sm" onClick={models.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {!models.isLoading && !models.isError && total === 0 ? (
        <p className="text-sm">{t('highlights.wizard.modelsEmpty')}</p>
      ) : null}
      {!models.isLoading && total > 0 && total < limits.minModels ? (
        <p className="text-muted-foreground text-xs">{t('highlights.wizard.modelsNotEnough')}</p>
      ) : null}
      {models.rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('common.noResults')}</p>
      ) : (
        <div className="touch-pan-y overflow-x-hidden rounded-md border p-2">
          <Virtuoso
            style={{ height: PARALLEL_MODEL_LIST_HEIGHT }}
            data={models.rows}
            computeItemKey={parallelModelRowKey}
            itemContent={models.itemContent}
          />
        </div>
      )}
    </div>
  );
}
