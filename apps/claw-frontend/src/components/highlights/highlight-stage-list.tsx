import { HighlightStageStatus } from '@claw/shared-types';
import { Check, Circle, Loader2, Minus, TriangleAlert } from 'lucide-react';

import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightStageListProps } from '@/types/highlight-component.types';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';

/** The pipeline stages with real counts. A stage without a total shows no invented percentage. */
export function HighlightStageList({ stages, t }: HighlightStageListProps): React.ReactElement {
  return (
    <ol className="grid grid-cols-1 gap-1">
      {stages.map((stage) => (
        <li key={stage.stage} className="flex flex-wrap items-center gap-2 text-sm">
          {stage.status === HighlightStageStatus.RUNNING ? (
            <Loader2 className="text-primary h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          {stage.status === HighlightStageStatus.SUCCEEDED ? (
            <Check className="text-success h-4 w-4" aria-hidden="true" />
          ) : null}
          {stage.status === HighlightStageStatus.PENDING ? (
            <Circle className="text-muted-foreground h-4 w-4" aria-hidden="true" />
          ) : null}
          {stage.status === HighlightStageStatus.SKIPPED ? (
            <Minus className="text-muted-foreground h-4 w-4" aria-hidden="true" />
          ) : null}
          {stage.status === HighlightStageStatus.DEGRADED ||
          stage.status === HighlightStageStatus.FAILED ? (
            <TriangleAlert className="text-warning h-4 w-4" aria-hidden="true" />
          ) : null}
          <span>{t(highlightEnumKey(HighlightEnumSection.STAGES, stage.stage))}</span>
          <span className="text-muted-foreground text-xs">
            {t(highlightEnumKey(HighlightEnumSection.STAGE_STATUS, stage.status))}
          </span>
          {stage.unitsTotal > 1 ? (
            <span className="text-muted-foreground text-xs">
              {t('highlights.job.stageUnits', {
                done: stage.unitsDone,
                total: stage.unitsTotal,
              })}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
