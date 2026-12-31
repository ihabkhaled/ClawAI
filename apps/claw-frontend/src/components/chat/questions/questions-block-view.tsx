'use client';

import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { useTranslation } from '@/lib/i18n';
import type { QuestionsBlockViewProps } from '@/types/question-set.types';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

// The questions as they stay in the transcript: what was asked and what was offered. Answering happens in
// the panel above the composer; the answers then appear as the user's next message.
export function QuestionsBlockView({
  set,
  citations,
}: QuestionsBlockViewProps): React.ReactElement {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="questions-block">
      {set.intro === '' ? null : <AnswerText content={set.intro} citations={citations} />}
      <ol className="flex list-decimal flex-col gap-2 ps-5">
        {set.items.map((item) => (
          <li key={item.id} className="min-w-0 break-words">
            <p className="font-medium" dir={resolveTextDirection(item.question)}>
              {item.question}
            </p>
            <ul className="mt-1 flex list-disc flex-col gap-0.5 ps-5">
              {item.options.map((option) => (
                <li key={option.id}>
                  <span dir={resolveTextDirection(option.label)}>{option.label}</span>
                  {option.recommended === true ? (
                    <span className="text-muted-foreground ms-2 text-xs">
                      {t('chatQuestions.recommended')}
                    </span>
                  ) : null}
                  {option.description === undefined ? null : (
                    <span
                      className="text-muted-foreground block text-xs"
                      dir={resolveTextDirection(option.description)}
                    >
                      {option.description}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
