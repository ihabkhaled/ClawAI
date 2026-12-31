'use client';

import { useTranslation } from '@/lib/i18n';

/** Stands for the question block while the answer is still writing it. */
export function QuestionsPreparingLine(): React.ReactElement {
  const { t } = useTranslation();
  return (
    <p className="text-muted-foreground text-sm" role="status">
      {t('chatQuestions.preparing')}
    </p>
  );
}
