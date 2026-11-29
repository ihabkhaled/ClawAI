import { useTranslation } from '@/lib/i18n';
import type { ShortenedTableLabels } from '@/types/markdown-table.types';

/** The note's words in the interface language. The counts are filled in by the note. */
export function useShortenedTableLabels(): ShortenedTableLabels {
  const { t } = useTranslation();
  return {
    shortened: t('markdownTable.shortened'),
    hidden: t('markdownTable.hidden'),
    download: t('markdownTable.download'),
  };
}
