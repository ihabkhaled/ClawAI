'use client';

import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import type { PipelineStageItemProps } from '@/types';
import { formatStageDuration } from '@/utilities/format-duration.utility';

export function PipelineStageItem({ stage, stageNumber, citations, t }: PipelineStageItemProps) {
  const locale = useDisplayLocale();
  return (
    <Card className="border-muted">
      <CardContent className="pt-3">
        <div className="mb-2 flex items-center gap-2">
          <span className="bg-primary text-primary-foreground flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold">
            {stageNumber}
          </span>
          <span className="text-sm font-medium">{stage.stageName}</span>
          <Badge variant="secondary" className="text-xs">
            {t('pipeline.model')}: {stage.model}
          </Badge>
          <span className="text-muted-foreground ms-auto text-xs">
            {t('pipeline.latency')}: {formatStageDuration(stage.latencyMs, locale)}
          </span>
        </div>
        <AnswerText
          content={stage.output}
          citations={citations}
          markdownClassName="text-muted-foreground max-h-32 min-w-0 overflow-y-auto text-xs"
        />
      </CardContent>
    </Card>
  );
}
