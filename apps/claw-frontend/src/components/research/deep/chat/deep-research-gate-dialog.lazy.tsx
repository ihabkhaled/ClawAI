'use client';

import dynamic from 'next/dynamic';

/** The box before a send, fetched only when it opens: it adds no weight to the composer's first paint. */
export const DeepResearchGateDialogLazy = dynamic(
  async () => (await import('./deep-research-gate-dialog')).DeepResearchGateDialog,
  { ssr: false },
);
