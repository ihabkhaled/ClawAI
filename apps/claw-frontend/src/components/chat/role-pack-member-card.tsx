'use client';

import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import type { RolePackMemberCardProps } from '@/types';

export function RolePackMemberCard({ member, t }: RolePackMemberCardProps): React.ReactElement {
  return (
    <Card className="border-border">
      <CardHeader className="pt-3 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{member.role}</Badge>
          <span className="text-muted-foreground text-xs">
            {t('rolePack.model')}: {member.model}
          </span>
          <span className="text-muted-foreground ms-auto text-xs">
            {t('rolePack.latency')}: {String(member.latencyMs)}ms
          </span>
        </div>
      </CardHeader>
      <CardContent className="pb-3">
        <BidiPlainText content={member.output} className="text-foreground text-sm" />
      </CardContent>
    </Card>
  );
}
