'use client';

import { ArrowRight, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BadgeVariant, ConsensusConfidenceLevel } from '@/enums';
import type { ConsensusSynthesisCardProps } from '@/types/component.types';

export function ConsensusSynthesisCard({
  synthesis,
  metadata,
  message,
  onViewInThread,
  t,
}: ConsensusSynthesisCardProps) {
  const getConfidenceVariant = (): BadgeVariant => {
    if (synthesis.confidenceLevel === ConsensusConfidenceLevel.HIGH) {
      return BadgeVariant.DEFAULT;
    }
    if (synthesis.confidenceLevel === ConsensusConfidenceLevel.MEDIUM) {
      return BadgeVariant.SECONDARY;
    }
    return BadgeVariant.OUTLINE;
  };

  const getConfidenceLabel = (): string => {
    if (synthesis.confidenceLevel === ConsensusConfidenceLevel.HIGH) {
      return t('consensus.high');
    }
    if (synthesis.confidenceLevel === ConsensusConfidenceLevel.MEDIUM) {
      return t('consensus.medium');
    }
    return t('consensus.low');
  };

  const confidenceVariant = getConfidenceVariant();
  const confidenceLabel = getConfidenceLabel();

  const scorePercent = Math.round(synthesis.agreementScore * 100);

  return (
    <Card className="border-primary/20">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">{t('consensus.synthesisTitle')}</CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant={confidenceVariant}>
              {t('consensus.confidenceLevel')}: {confidenceLabel}
            </Badge>
            <Badge variant="secondary">
              {t('consensus.agreementScore')}: {scorePercent}%
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <AnswerBody
          content={synthesis.finalAnswer}
          metadata={metadata}
          message={message}
          textClassName="min-w-0 text-sm leading-relaxed"
        />

        {synthesis.agreements.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-muted-foreground text-xs font-medium">{t('consensus.agreements')}</p>
            <ul className="space-y-1">
              {synthesis.agreements.map((item) => (
                <li key={item} className="text-foreground flex items-start gap-1.5 text-xs">
                  <CheckCircle2 className="text-success mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <BidiPlainText content={item} className="min-w-0" />
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {synthesis.disagreements.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-muted-foreground text-xs font-medium">
              {t('consensus.disagreements')}
            </p>
            <ul className="space-y-1">
              {synthesis.disagreements.map((item) => (
                <li key={item} className="text-foreground flex items-start gap-1.5 text-xs">
                  <XCircle className="text-warning mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <BidiPlainText content={item} className="min-w-0" />
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {synthesis.contradictions.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-muted-foreground text-xs font-medium">
              {t('consensus.contradictions')}
            </p>
            <ul className="space-y-1">
              {synthesis.contradictions.map((item) => (
                <li key={item} className="text-foreground flex items-start gap-1.5 text-xs">
                  <AlertTriangle className="text-destructive mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <BidiPlainText content={item} className="min-w-0" />
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {synthesis.synthesisRationale ? (
          <div className="text-muted-foreground text-xs">
            <span className="font-medium">{t('consensus.synthesisRationaleLabel')}: </span>
            <BidiPlainText content={synthesis.synthesisRationale} className="mt-0.5" />
          </div>
        ) : null}

        <div className="flex justify-end pt-1">
          <Button variant="outline" size="sm" onClick={onViewInThread}>
            {t('consensus.viewInThread')}
            <ArrowRight className="ms-1.5 h-3.5 w-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
