import dynamic from 'next/dynamic';

/** The privacy warning, loaded only when it is needed: it sits under every message bubble. */
export const DeepResearchDisclosureDialogLazy = dynamic(
  async () => (await import('./deep-research-disclosure-dialog')).DeepResearchDisclosureDialog,
  { ssr: false },
);
