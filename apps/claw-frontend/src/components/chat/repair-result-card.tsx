'use client';

import { ExternalLink } from 'lucide-react';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { REPAIR_TYPE_LABEL_KEYS } from '@/constants/repair-type.constants';
import type { RepairResultCardProps } from '@/types';

import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';

export function RepairResultCard({
  result,
  onViewInThread,
  t,
}: RepairResultCardProps): React.ReactElement {
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{t('repair.resultTitle')}</CardTitle>
          <Button variant="outline" size="sm" onClick={onViewInThread}>
            <ExternalLink className="me-2 h-3 w-3" />
            {t('repair.viewInThread')}
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {result.metadata.repairTypes.map((type) => (
            <Badge key={type} variant="secondary" className="text-xs">
              {t(REPAIR_TYPE_LABEL_KEYS[type])}
            </Badge>
          ))}
        </div>
        <p className="text-muted-foreground text-xs">
          {t('repair.provider')}: {result.metadata.repairProvider} &middot; {t('repair.model')}:{' '}
          {result.metadata.repairModel}
        </p>
      </CardHeader>
      <CardContent>
        <div className="bg-muted/40 min-w-0 rounded-md p-3">
          <AnswerBody
            content={result.content}
            metadata={result.metadata}
            message={result.message}
            textClassName="text-sm"
          />
          <EffortNoticeLine metadata={result.metadata} />
        </div>
      </CardContent>
    </Card>
  );
}
