'use client';

import dynamic from 'next/dynamic';

/** Fetched only when a thread holds a Deep research message; ordinary chats never load it. */
export const DeepResearchBubbleLazy = dynamic(
  async () => (await import('./deep-research-bubble')).DeepResearchBubble,
  { ssr: false },
);
