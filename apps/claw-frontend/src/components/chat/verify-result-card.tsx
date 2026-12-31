'use client';

import { CheckCircle2, ExternalLink, ShieldCheck } from 'lucide-react';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { VerifyResultCardProps } from '@/types';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

// Result card rendered in the verify lab page's `resultSlot`. Matches the
// visual language of the other orchestration result cards
// (RolePackResultCard, CostEnsembleResultCard …) — pill badges in the
// header, monospace content in a muted-bg block, and a "view in thread"
// button so the user can drop into the full conversation if they want
// to follow up.
//
// Issues are rendered as a bulleted list of warnings; the section is
// omitted entirely when the verifier returned zero issues so we don't
// show an awkward "Issues" heading with nothing under it.
export function VerifyResultCard({
  result,
  onViewInThread,
  t,
}: VerifyResultCardProps): React.ReactElement {
  const scorePercent = Math.round(result.metadata.verifierScore * 100);
  const hasIssues = result.metadata.verifierIssues.length > 0;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="text-primary h-4 w-4" aria-hidden="true" />
            {t('verify.verified')}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="gap-1">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              {t('verify.verifierScore')}: {scorePercent}%
            </Badge>
            <Badge variant="outline">
              {t('verify.revisions')}: {String(result.metadata.revisionCount)}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <AnswerBody
          content={result.content}
          metadata={result.metadata}
          message={result.message}
          textClassName="bg-muted text-foreground min-w-0 rounded-md p-3 text-sm"
        />
        <EffortNoticeLine metadata={result.metadata} />

        {hasIssues ? (
          <div>
            <p className="text-muted-foreground mb-1 text-sm font-medium">{t('verify.issues')}</p>
            <ul className="text-muted-foreground list-inside list-disc space-y-1 text-sm">
              {result.metadata.verifierIssues.map((issue) => (
                <li key={issue} dir={resolveTextDirection(issue)}>
                  {issue}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={onViewInThread}>
            <ExternalLink className="me-2 h-3 w-3" aria-hidden="true" />
            {t('verify.viewInThread')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
