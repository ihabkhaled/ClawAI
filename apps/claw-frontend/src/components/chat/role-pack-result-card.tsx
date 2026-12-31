'use client';

import { ExternalLink } from 'lucide-react';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { RolePackMemberCard } from '@/components/chat/role-pack-member-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ROLE_PACK_LABEL_KEYS } from '@/constants/role-pack.constants';
import type { RolePackResultCardProps } from '@/types';
import { readAnswerBodyView } from '@/utilities/answer-body.utility';
import { codeLabel } from '@/utilities/code-label.utility';

export function RolePackResultCard({
  result,
  onViewInThread,
  t,
}: RolePackResultCardProps): React.ReactElement {
  const { citations } = readAnswerBodyView(result.metadata);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base">{t('rolePack.title')}</CardTitle>
              <Badge variant="outline">
                {codeLabel(ROLE_PACK_LABEL_KEYS, result.metadata.pack, t)}
              </Badge>
            </div>
            <Button variant="outline" size="sm" onClick={onViewInThread}>
              <ExternalLink className="me-2 h-3 w-3" />
              {t('rolePack.viewInThread')}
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

      {result.metadata.members.length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-muted-foreground text-sm font-semibold">
            {t('rolePack.teamBreakdown')}
          </h3>
          {result.metadata.members.map((member, i) => (
            <RolePackMemberCard
              citations={citations}
              key={`${member.role}-${String(i)}`}
              member={member}
              t={t}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
