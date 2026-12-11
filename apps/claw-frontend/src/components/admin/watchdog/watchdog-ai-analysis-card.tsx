import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import {
  WATCHDOG_AI_ASSESSMENT_LABEL_KEYS,
  WATCHDOG_AI_FAILURE_LABEL_KEYS,
} from '@/constants/watchdog-response.constants';
import { WatchdogAiAssessment } from '@/enums/watchdog-ai-assessment.enum';
import { WatchdogAiFailure } from '@/enums/watchdog-ai-failure.enum';
import type { WatchdogAiAnalysisCardProps } from '@/types/watchdog-response.types';
import { formatDateTimeSafe } from '@/utilities';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** What the model said, as plain text. It is advice: nothing acts on it. */
export function WatchdogAiAnalysisCard({ analysis, t }: WatchdogAiAnalysisCardProps): ReactElement {
  const { verdict } = analysis;
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="watchdog-ai-analysis">
      {verdict === null ? (
        <p role="alert">
          {t(
            WATCHDOG_AI_FAILURE_LABEL_KEYS[analysis.failure ?? WatchdogAiFailure.UNREADABLE_REPLY],
          )}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                verdict.assessment === WatchdogAiAssessment.LIKELY_REAL
                  ? 'destructive'
                  : 'secondary'
              }
            >
              {t(WATCHDOG_AI_ASSESSMENT_LABEL_KEYS[verdict.assessment])}
            </Badge>
            <span className="text-muted-foreground">
              {t('adminWatchdog.ai.confidence', {
                percent: String(Math.round(verdict.confidence * 100)),
              })}
            </span>
          </div>
          <p dir="auto" className="[overflow-wrap:anywhere]">
            {verdict.explanation}
          </p>
          {/* The direction goes on the text, not the item: the bullet follows the item's direction
              and an English step on an Arabic page lost it outside the padding. */}
          <ul className="list-disc ps-5">
            {verdict.suggestedSteps.map((step) => (
              <li key={step} className="[overflow-wrap:anywhere]">
                <bdi dir={resolveTextDirection(step)}>{step}</bdi>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="text-muted-foreground">
        <span dir="ltr" className="[overflow-wrap:anywhere]">
          {analysis.model}
        </span>{' '}
        · {formatDateTimeSafe(analysis.createdAt)}
      </p>
    </div>
  );
}
