'use client';

import type { ReactElement } from 'react';

import { ShortenedTableNotice } from '@/components/markdown/shortened-table-notice';
import { useShortenedTableLabels } from '@/hooks/markdown/use-shortened-table-labels';
import type { ShortenedTableNoticeProps } from '@/types/markdown-table.types';

/** The note in the interface language, for surfaces that render in the browser. */
export function TranslatedShortenedTableNotice({
  table,
}: Pick<ShortenedTableNoticeProps, 'table'>): ReactElement {
  const labels = useShortenedTableLabels();
  return <ShortenedTableNotice table={table} labels={labels} />;
}
