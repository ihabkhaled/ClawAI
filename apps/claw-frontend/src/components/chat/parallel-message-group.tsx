'use client';

import { CompareJudgeRanking } from '@/components/chat/compare-judge-ranking';
import { CompareResultCard } from '@/components/chat/compare-result-card';
import { ReplyChoiceRow } from '@/components/chat/reply-choice/reply-choice-row';
import { Badge } from '@/components/ui/badge';
import { ParallelModelStatus } from '@/enums';
import { useParallelMessageGroup } from '@/hooks/chat/use-parallel-message-group';
import type { ParallelMessageGroupProps } from '@/types';
import { getParallelColClass } from '@/utilities';

export function ParallelMessageGroup({
  messages,
  t,
}: ParallelMessageGroupProps): React.ReactElement {
  // In-thread compare results reuse the same rich card as /chat/compare:
  // Raw / Copy / Download .md toolbar + Latency / Tokens / Judge / Image
  // delivery footer strip. One component, two surfaces — no JSX duplication.
  const { responses, fastestModel, bestModel, bestIsJudged, judgeVerdict, canPickReply } =
    useParallelMessageGroup(messages);
  const colClass = getParallelColClass(messages.length);

  return (
    <div className="w-full space-y-2">
      <div className="flex items-center gap-1.5">
        <span className="text-muted-foreground text-xs font-medium">{t('compare.title')}</span>
        <Badge variant="secondary" className="text-xs">
          {t('compare.modelCount', { count: messages.length })}
        </Badge>
      </div>

      {canPickReply ? (
        <p className="text-muted-foreground text-xs">{t('replyChoice.hint')}</p>
      ) : null}

      {judgeVerdict === null ? null : <CompareJudgeRanking verdict={judgeVerdict} t={t} />}

      <div className={`grid gap-3 ${colClass}`}>
        {responses.map((response) => (
          <CompareResultCard
            key={`${response.provider}:${response.model}`}
            response={response}
            isFastest={
              response.status === ParallelModelStatus.COMPLETED && response.model === fastestModel
            }
            isBest={
              response.status === ParallelModelStatus.COMPLETED &&
              response.model === bestModel &&
              (bestIsJudged || bestModel !== fastestModel)
            }
            replyChoice={
              response.message === undefined ? null : (
                <ReplyChoiceRow message={response.message} t={t} />
              )
            }
            t={t}
          />
        ))}
      </div>
    </div>
  );
}
