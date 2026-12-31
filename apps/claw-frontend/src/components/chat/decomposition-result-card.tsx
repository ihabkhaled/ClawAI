import { ExternalLink } from 'lucide-react';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { SubTaskResultCard } from '@/components/chat/sub-task-result-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { DecompositionResultCardProps } from '@/types';
import { readAnswerBodyView } from '@/utilities/answer-body.utility';

export function DecompositionResultCard({
  result,
  onViewInThread,
  t,
}: DecompositionResultCardProps) {
  const { citations } = readAnswerBodyView(result.metadata);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">{t('decompose.resultTitle')}</CardTitle>
            <Button variant="outline" size="sm" onClick={onViewInThread}>
              <ExternalLink className="me-2 h-3 w-3" />
              {t('decompose.viewInThread')}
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

      {result.metadata.subTasks.length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-muted-foreground text-sm font-semibold">
            {t('decompose.subTasksHeader')}
          </h3>
          {result.metadata.subTasks.map((subTask, i) => (
            <SubTaskResultCard
              citations={citations}
              key={subTask.title}
              subTask={subTask}
              index={i}
              t={t}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
