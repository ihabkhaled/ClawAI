import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import type { SubTaskResultCardProps } from '@/types';
import { formatStageDuration } from '@/utilities/format-duration.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

export function SubTaskResultCard({ subTask, index, citations, t }: SubTaskResultCardProps) {
  const locale = useDisplayLocale();
  return (
    <Card className="border-muted">
      <CardHeader className="pt-3 pb-2">
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground text-xs font-semibold">{String(index + 1)}.</span>
          <CardTitle className="text-sm" dir={resolveTextDirection(subTask.title)}>
            {subTask.title}
          </CardTitle>
          <Badge variant="secondary" className="ms-auto text-xs">
            {t('decompose.category')}: {subTask.category}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="pb-3">
        <AnswerText
          content={subTask.result}
          citations={citations}
          markdownClassName="text-foreground mb-2 text-sm min-w-0"
        />
        <div className="text-muted-foreground flex gap-4 text-xs">
          <span>
            {t('decompose.model')}: {subTask.model}
          </span>
          <span>
            {t('decompose.latencyMs')}: {formatStageDuration(subTask.latencyMs, locale)}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
