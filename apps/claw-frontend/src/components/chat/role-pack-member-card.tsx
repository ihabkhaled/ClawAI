'use client';

import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import type { RolePackMemberCardProps } from '@/types';
import { formatStageDuration } from '@/utilities/format-duration.utility';

export function RolePackMemberCard({
  member,
  citations,
  t,
}: RolePackMemberCardProps): React.ReactElement {
  const locale = useDisplayLocale();
  return (
    <Card className="border-border">
      <CardHeader className="pt-3 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{member.role}</Badge>
          <span className="text-muted-foreground text-xs">
            {t('rolePack.model')}: {member.model}
          </span>
          <span className="text-muted-foreground ms-auto text-xs">
            {t('rolePack.latency')}: {formatStageDuration(member.latencyMs, locale)}
          </span>
        </div>
      </CardHeader>
      <CardContent className="pb-3">
        <AnswerText
          content={member.output}
          citations={citations}
          markdownClassName="text-foreground text-sm min-w-0"
        />
      </CardContent>
    </Card>
  );
}
