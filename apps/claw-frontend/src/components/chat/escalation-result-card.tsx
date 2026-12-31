import { CheckCircle2, ExternalLink, GitFork } from 'lucide-react';
import type * as React from 'react';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import type { EscalationResultCardProps } from '@/types';
import { getEscalationStatusBadgeVariant, getEscalationStatusLabel } from '@/utilities';

export function EscalationResultCard({
  result,
  onViewInThread,
  t,
}: EscalationResultCardProps): React.ReactElement {
  const { metadata } = result;
  const statusVariant = getEscalationStatusBadgeVariant(metadata.status);
  const statusLabel = getEscalationStatusLabel(metadata.status, t);

  return (
    <Card>
      <CardHeader className="pt-4 pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            <GitFork className="h-4 w-4" />
            {t('escalation.resultTitle')}
          </CardTitle>
          <Badge variant={statusVariant} className="text-xs">
            {statusLabel}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-4 text-sm">
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t('escalation.stepUsed')}:</span>
            <span className="font-medium">{metadata.stepUsed}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t('escalation.totalSteps')}:</span>
            <span className="font-medium">{metadata.totalSteps}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {metadata.escalated ? (
              <Badge variant="secondary" className="text-xs">
                <GitFork className="me-1 h-3 w-3" />
                {t('escalation.escalated')}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-xs">
                <CheckCircle2 className="me-1 h-3 w-3" />
                {t('escalation.notEscalated')}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t('escalation.finalModel')}:</span>
            <span className="text-xs font-medium">
              {metadata.finalProvider} / {metadata.finalModel}
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-muted-foreground text-xs font-medium">{t('escalation.finalAnswer')}</p>
          <div className="bg-muted/30 min-w-0 rounded-md border p-3 text-sm">
            <AnswerBody content={result.content} metadata={metadata} message={result.message} />
            <EffortNoticeLine metadata={result.metadata} />
          </div>
        </div>
      </CardContent>
      <CardFooter className="pt-0">
        <Button variant="outline" size="sm" onClick={onViewInThread}>
          <ExternalLink className="me-2 h-4 w-4" />
          {t('escalation.viewInThread')}
        </Button>
      </CardFooter>
    </Card>
  );
}
