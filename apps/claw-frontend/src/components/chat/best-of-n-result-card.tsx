import { ExternalLink } from 'lucide-react';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { CandidateCard } from '@/components/chat/candidate-card';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { BestOfNResultCardProps } from '@/types';
import { readAnswerBodyView } from '@/utilities/answer-body.utility';

export function BestOfNResultCard({
  result,
  onViewInThread,
  t,
}: BestOfNResultCardProps): React.ReactElement {
  const { citations } = readAnswerBodyView(result.metadata);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">{t('bestOfN.resultTitle')}</CardTitle>
            <Button variant="outline" size="sm" onClick={onViewInThread}>
              <ExternalLink className="me-2 h-3 w-3" />
              {t('bestOfN.viewInThread')}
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

      {result.metadata.candidates.length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-muted-foreground text-sm font-semibold">
            {t('bestOfN.candidatesHeader')}
          </h3>
          {result.metadata.candidates.map((candidate) => (
            <CandidateCard
              citations={citations}
              key={`${candidate.model}-${String(candidate.rank)}`}
              candidate={candidate}
              t={t}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
