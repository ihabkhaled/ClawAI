'use client';

import { ExternalLink } from 'lucide-react';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { PipelineStageItem } from '@/components/chat/pipeline-stage-item';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { PipelineResultCardProps } from '@/types';
import { readAnswerBodyView } from '@/utilities/answer-body.utility';

export function PipelineResultCard({ result, onViewInThread, t }: PipelineResultCardProps) {
  const { citations } = readAnswerBodyView(result.metadata);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">{t('pipeline.title')}</CardTitle>
            <Button variant="outline" size="sm" onClick={onViewInThread}>
              <ExternalLink className="me-2 h-3 w-3" />
              {t('pipeline.viewInThread')}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <AnswerBody
            content={result.content}
            metadata={result.metadata}
            message={result.message}
            textClassName="text-foreground min-w-0 text-sm"
          />
          <EffortNoticeLine metadata={result.metadata} />
        </CardContent>
      </Card>

      {result.metadata.stages.length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-muted-foreground text-sm font-semibold">
            {t('pipeline.stageBreakdown')}
          </h3>
          {result.metadata.stages.map((stage, i) => (
            <PipelineStageItem
              citations={citations}
              key={`${stage.stageName}-${String(i)}`}
              stage={stage}
              stageNumber={i + 1}
              t={t}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
