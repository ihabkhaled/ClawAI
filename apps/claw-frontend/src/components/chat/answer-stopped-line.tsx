'use client';

import { CircleStop } from 'lucide-react';

import { useTranslation } from '@/lib/i18n';
import type { AnswerStoppedLineProps } from '@/types/answer-stopped.types';

function AnswerStoppedText(): React.ReactElement {
  const { t } = useTranslation();

  return (
    <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
      <CircleStop className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {t('chat.stoppedNotice')}
    </p>
  );
}

/** Says, under an answer, that it was stopped before it finished. */
export function AnswerStoppedLine({ metadata }: AnswerStoppedLineProps): React.ReactElement | null {
  // The words are only looked up for a stopped answer, like the effort notice.
  return metadata?.['answerStopped'] === true ? <AnswerStoppedText /> : null;
}
