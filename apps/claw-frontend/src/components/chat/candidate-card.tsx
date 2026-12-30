import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import type { CandidateCardProps } from '@/types';
import { formatStageDuration } from '@/utilities/format-duration.utility';

export function CandidateCard({ candidate, citations, t }: CandidateCardProps) {
  const locale = useDisplayLocale();
  const scorePercent = Math.round(candidate.qualityScore * 100);

  return (
    <Card className="border-muted">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm">
            {t('bestOfN.rank')} #{String(candidate.rank)} — {candidate.model}
          </CardTitle>
          <div className="flex gap-2">
            <Badge variant="outline">
              {t('bestOfN.score')}: {String(scorePercent)}%
            </Badge>
            <Badge variant="secondary">
              {t('bestOfN.latency')}: {formatStageDuration(candidate.latencyMs, locale)}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <AnswerText
          content={candidate.content}
          citations={citations}
          markdownClassName="text-foreground text-sm min-w-0"
        />
      </CardContent>
    </Card>
  );
}
