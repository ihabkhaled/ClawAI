'use client';

import { Check } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { CardFooter } from '@/components/ui/card';
import { ReplyChoiceState } from '@/enums/reply-choice-state.enum';
import { useReplyChoice } from '@/hooks/chat/use-reply-choice';
import type { ReplyChoiceRowProps } from '@/types/reply-choice.types';

export function ReplyChoiceRow({ message, t }: ReplyChoiceRowProps): React.ReactElement | null {
  const { state, canPick, isSaving, choose } = useReplyChoice({ message, t });

  if (state === null && !canPick) {
    return null;
  }

  return (
    <CardFooter className="border-border/60 shrink-0 flex-wrap justify-between gap-2 border-t pt-3">
      {state === ReplyChoiceState.CHOSEN ? (
        <span className="text-success inline-flex items-center gap-1 text-xs font-medium">
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {t('replyChoice.inUse')}
        </span>
      ) : null}
      {state === ReplyChoiceState.NOT_CHOSEN ? (
        <span className="text-muted-foreground text-xs">{t('replyChoice.notUsed')}</span>
      ) : null}
      {canPick ? (
        <Button variant="outline" size="sm" disabled={isSaving} onClick={choose}>
          {t('replyChoice.use')}
        </Button>
      ) : null}
    </CardFooter>
  );
}
