'use client';

import { PictureCard } from '@/components/chat/answer-body/picture-card';
import { useAnswerPictures } from '@/hooks/chat/use-answer-pictures';
import type { PictureCardsProps } from '@/types/answer-pictures.types';

/** Small pictures from the pages an answer used, under the answer on every chat surface (rules/59). */
export function PictureCards(props: PictureCardsProps): React.ReactElement | null {
  const { t, items } = useAnswerPictures(props);
  if (items.length === 0) {
    return null;
  }
  return (
    <section aria-label={t('answerPictures.title')} className="mt-3 min-w-0">
      <ul className="flex list-none flex-wrap gap-2 p-0">
        {items.map((picture) => (
          <li key={picture.fileId} className="w-36 max-w-full min-w-0">
            <PictureCard picture={picture} />
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground mt-1 text-xs">{t('answerPictures.rights')}</p>
    </section>
  );
}
