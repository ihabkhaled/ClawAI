'use client';

import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import type { PipelineStageItemProps } from '@/types';
import { formatStageDuration } from '@/utilities/format-duration.utility';

export function PipelineStageItem({ stage, stageNumber, t }: PipelineStageItemProps) {
  const locale = useDisplayLocale();
  const outputPreview =
    stage.output.length > 200 ? `${stage.output.slice(0, 200)}...` : stage.output;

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
        <BidiPlainText content={outputPreview} className="text-muted-foreground text-xs" />
      </CardContent>
    </Card>
  );
}
