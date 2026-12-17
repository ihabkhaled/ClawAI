'use client';

import dynamic from 'next/dynamic';

/** AUTO's offer card, fetched only when a message carries a suggestion. */
export const DeepResearchSuggestionCardLazy = dynamic(
  async () => (await import('./deep-research-suggestion-card')).DeepResearchSuggestionCard,
  { ssr: false },
);
