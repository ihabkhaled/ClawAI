import { CheckCircle, XCircle, Zap } from 'lucide-react';

import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { AttachmentDeliveryChip } from '@/components/chat/attachments/attachment-delivery-chip';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ParallelModelStatus } from '@/enums';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import type { ParallelResponseCardProps } from '@/types';
import { formatCount, formatLatency } from '@/utilities';

export function ParallelResponseCard({ response, isFastest, t }: ParallelResponseCardProps) {
  const locale = useDisplayLocale();
  const isCompleted = response.status === ParallelModelStatus.COMPLETED;
  const isFailed = response.status === ParallelModelStatus.FAILED;

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="truncate text-sm">{response.model}</CardTitle>
            <Badge variant="outline" className="mt-1 text-xs">
              {response.provider}
            </Badge>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {isFastest && isCompleted ? (
              <Badge variant="default" className="gap-1 text-xs">
                <Zap className="h-3 w-3" />
                {t('compare.fastest')}
              </Badge>
            ) : null}
            {isCompleted ? <CheckCircle className="text-success h-4 w-4" /> : null}
            {isFailed ? <XCircle className="text-destructive h-4 w-4" /> : null}
          </div>
        </div>

        <div className="text-muted-foreground mt-1 flex flex-wrap gap-2 text-xs">
          <span>
            {t('compare.latency')}: {formatLatency(response.latencyMs, locale)}
          </span>
          {response.inputTokens !== null ? (
            <span>
              {t('compare.tokens')}: {formatCount(response.inputTokens, locale)}/
              {formatCount(response.outputTokens ?? 0, locale)}
            </span>
          ) : null}
          {response.attachmentDelivery && response.attachmentDelivery.length > 0 ? (
            <AttachmentDeliveryChip delivery={response.attachmentDelivery} />
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="flex-1">
        {isFailed && response.errorMessage ? (
          <p className="text-destructive text-sm">{response.errorMessage}</p>
        ) : (
          <AnswerText
            content={response.content}
            markdownClassName="prose prose-sm dark:prose-invert max-w-none"
          />
        )}
      </CardContent>
    </Card>
  );
}
