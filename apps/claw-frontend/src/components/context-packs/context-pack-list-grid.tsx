import { BookOpen } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import type { ContextPackListGridProps } from '@/types';
import { formatTimeAgo } from '@/utilities';

export function ContextPackListGrid({
  packs,
  onSelectPack,
}: ContextPackListGridProps): React.ReactElement {
  const locale = useDisplayLocale();
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2 @4xl:grid-cols-3">
        {packs.map((pack) => (
          <Card
            key={pack.id}
            className="group hover:border-primary/50 cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-md"
            onClick={() => onSelectPack(pack.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectPack(pack.id);
              }
            }}
            role="button"
            tabIndex={0}
            aria-label={pack.name}
          >
            <CardHeader className="pb-2">
              <div className="flex items-start gap-3">
                <div
                  className="bg-primary/10 text-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                  aria-hidden="true"
                >
                  <BookOpen className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <CardTitle className="truncate text-base">{pack.name}</CardTitle>
                  {pack.description ? (
                    <p className="text-muted-foreground line-clamp-2 text-sm">{pack.description}</p>
                  ) : null}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-muted-foreground flex items-center justify-between text-xs">
                {pack.scope ? (
                  <Badge variant="outline" className="text-xs">
                    {pack.scope}
                  </Badge>
                ) : (
                  <span />
                )}
                <span title={pack.updatedAt}>{formatTimeAgo(pack.updatedAt, locale)}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
