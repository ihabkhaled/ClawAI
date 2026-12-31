import { ExternalLink } from 'lucide-react';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { CostTierBadge } from '@/components/chat/cost-tier-badge';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { COST_TIER_LABEL_KEYS } from '@/constants';
import type { CostEnsembleResultCardProps } from '@/types';

export function CostEnsembleResultCard({
  result,
  onViewInThread,
  t,
}: CostEnsembleResultCardProps): React.ReactElement {
  const { classification, tier, candidates, selectedIndex } = result.metadata;

  const tierLabelKey = COST_TIER_LABEL_KEYS[tier] ?? COST_TIER_LABEL_KEYS['single'];
  const tierLabel = t(tierLabelKey ?? 'costEnsemble.tierSingle');

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base">{t('costEnsemble.tier')}</CardTitle>
              <CostTierBadge tier={tier} label={tierLabel} />
            </div>
            <Button variant="outline" size="sm" onClick={onViewInThread}>
              <ExternalLink className="me-2 h-3 w-3" />
              {t('costEnsemble.viewInThread')}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <p className="text-muted-foreground font-medium">{t('costEnsemble.complexity')}</p>
              <p className="font-semibold">{(classification.complexity * 100).toFixed(0)}%</p>
            </div>
            <div>
              <p className="text-muted-foreground font-medium">{t('costEnsemble.risk')}</p>
              <p className="font-semibold">{(classification.risk * 100).toFixed(0)}%</p>
            </div>
            <div>
              <p className="text-muted-foreground font-medium">{t('costEnsemble.ambiguity')}</p>
              <p className="font-semibold">{(classification.ambiguity * 100).toFixed(0)}%</p>
            </div>
          </div>
          <div className="text-sm">
            <p className="text-muted-foreground font-medium">{t('costEnsemble.reasoning')}</p>
            <BidiPlainText content={classification.reasoning} className="text-foreground mt-1" />
          </div>
          <div className="text-sm">
            <p className="text-muted-foreground font-medium">
              {t('costEnsemble.candidates')}: {String(candidates.length)}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            {t('costEnsemble.candidates')} #{String(selectedIndex + 1)}
          </CardTitle>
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
    </div>
  );
}
