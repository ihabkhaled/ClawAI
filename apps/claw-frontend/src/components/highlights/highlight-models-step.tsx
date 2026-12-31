import { Eye, X } from 'lucide-react';

import { ModelSeesImagesLabel } from '@/components/chat/model-sees-images-label';
import { HighlightFramesNotice } from '@/components/highlights/highlight-frames-notice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MODEL_SEES_IMAGES_LABEL_KEY } from '@/constants/model-capability-badge.constants';
import { PARALLEL_MODEL_LIST_HEIGHT } from '@/constants/model-picker.constants';
import { Virtuoso } from '@/lib/virtuoso';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import { isHighlightFrameCheckMissing } from '@/utilities/highlight-wizard.utility';
import { parallelModelRowKey } from '@/utilities/parallel-model-rows.utility';
import { pluralText } from '@/utilities/plural-text.utility';

/** Step 2: three to five AI models judge the video. The first one writes the titles. */
export function HighlightModelsStep({
  wizard,
}: HighlightWizardStepProps): React.ReactElement | null {
  const { t, locale, models } = wizard;
  const limits = wizard.config.config?.limits;
  if (limits === undefined) {
    return null;
  }
  const total = models.groups.reduce((sum, group) => sum + group.models.length, 0);
  const gone = models.selected.filter((pick) => pick.isUnavailable);
  // Below an administrator's own minimum the hint above already says what is required.
  const showsFramesNotice =
    models.selected.length > 0 &&
    models.visionCount >= limits.minVisionModels &&
    isHighlightFrameCheckMissing(models.visionCount);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-sm">
        {limits.minModels === limits.maxModels
          ? pluralText(t, locale, 'highlights.wizard.modelsHintExact', limits.maxModels)
          : t('highlights.wizard.modelsHint', { min: limits.minModels, max: limits.maxModels })}
        {limits.minVisionModels > 0
          ? ` ${t('highlights.wizard.modelsHintVision', { vision: limits.minVisionModels })}`
          : null}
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
              variant={pick.isUnavailable ? 'destructive' : 'secondary'}
              size="sm"
              className="touch:min-h-11 h-auto max-w-full gap-1 py-1"
              onClick={() => models.remove(pick.provider, pick.model)}
              // The label replaces the button's text for a screen reader, so it repeats it.
              aria-label={[
                t('highlights.wizard.modelsRemove', { model: pick.label }),
                ...(pick.seesImages ? [t(MODEL_SEES_IMAGES_LABEL_KEY)] : []),
                ...(pick.isUnavailable ? [t('highlights.retry.modelUnavailable')] : []),
              ].join(', ')}
            >
              <span className="flex min-w-0 flex-col items-start">
                <bdi className="max-w-full truncate">{pick.label}</bdi>
                {pick.seesImages ? <ModelSeesImagesLabel /> : null}
                {pick.isUnavailable ? (
                  <span className="text-xs">{t('highlights.retry.modelUnavailable')}</span>
                ) : null}
              </span>
              <X className="h-3 w-3 shrink-0" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ol>
      {gone.length === 0 ? null : (
        <p role="alert" className="text-destructive text-sm">
          {t('highlights.retry.modelsGone', { models: gone.map((pick) => pick.label).join(', ') })}
        </p>
      )}
      {models.selected.length < limits.minModels ? (
        <p className="text-muted-foreground text-xs">
          {pluralText(t, locale, 'highlights.wizard.invalidModels', limits.minModels)}
        </p>
      ) : null}
      {showsFramesNotice ? (
        <HighlightFramesNotice message={t('highlights.wizard.framesNotice')} uploadNote={null} />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="highlight-model-search"
          name="highlight-model-search"
          className="min-w-[10rem] flex-1"
          value={models.query}
          onChange={(event) => models.setQuery(event.target.value)}
          placeholder={t('highlights.wizard.modelsSearch')}
          aria-label={t('highlights.wizard.modelsSearch')}
        />
        <Button
          variant={models.seeingOnly ? 'default' : 'outline'}
          size="sm"
          className="min-h-11 gap-1"
          aria-pressed={models.seeingOnly}
          onClick={models.toggleSeeingOnly}
        >
          <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t(MODEL_SEES_IMAGES_LABEL_KEY)}
        </Button>
      </div>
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
      {models.isPartial ? (
        <div role="status" className="flex flex-wrap items-center gap-3">
          <p className="text-muted-foreground text-sm">{t('highlights.wizard.modelsPartial')}</p>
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
      {/* "No results" only when the search or filter hid them; loading, error and no models say their own. */}
      {models.rows.length === 0 && !models.isLoading && !models.isError && total > 0 ? (
        <p className="text-muted-foreground text-sm">{t('common.noResults')}</p>
      ) : null}
      {models.rows.length > 0 ? (
        <div className="touch-pan-y overflow-x-hidden rounded-md border p-2">
          <Virtuoso
            style={{ height: PARALLEL_MODEL_LIST_HEIGHT }}
            data={models.rows}
            computeItemKey={parallelModelRowKey}
            itemContent={models.itemContent}
          />
        </div>
      ) : null}
    </div>
  );
}
