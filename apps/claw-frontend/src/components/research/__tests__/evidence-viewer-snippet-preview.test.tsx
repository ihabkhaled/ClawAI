import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { EvidenceViewer } from '@/components/research/evidence-viewer';
import { ResearchProviderSelectionMode } from '@/enums/research-provider-selection-mode.enum';
import type { ResearchEvidenceBundle } from '@/types';

/**
 * Measured 2026-12-03 on a phone at 4x CPU: the research runs page held 30 runs of up to 40 evidence items,
 * each with a snippet of about 6 KB, which is 2.4 MB of text in the DOM and a 22 s main-thread block. The list
 * page shows a preview; a single result (chat details, deep research) still shows the whole snippet.
 */
const LONG_SNIPPET = `${'word '.repeat(1200)}END-OF-SNIPPET`;

const bundle: ResearchEvidenceBundle = {
  intent: 'long snippets',
  workflow: 'web',
  requestedModel: null,
  requestedProvider: null,
  providerSelection: {
    providerId: null,
    providerName: null,
    providerKind: null,
    selectionMode: ResearchProviderSelectionMode.AUTO,
    fallbackUsed: false,
    attemptedProviders: [],
  },
  helperModels: [],
  toolsUsed: [],
  items: [
    {
      id: 'evidence-1',
      title: 'Long source',
      url: 'https://example.com/a',
      snippet: LONG_SNIPPET,
      source: 'example.com',
      providerKind: null,
      publishedAt: null,
      fetchedAt: null,
      confidence: 0.9,
    },
    {
      id: 'evidence-2',
      title: 'Short source',
      url: 'https://example.com/b',
      snippet: 'A short snippet',
      source: 'example.com',
      providerKind: null,
      publishedAt: null,
      fetchedAt: null,
      confidence: 0.5,
    },
  ],
  warnings: [],
  generatedAt: '2026-12-03T00:00:00.000Z',
  mode: 'standard',
};

describe('EvidenceViewer snippet preview', () => {
  it('shows the whole snippet when no limit is given', () => {
    render(<EvidenceViewer locale="en" bundle={bundle} t={(key) => key} />);

    expect(screen.getByText(/END-OF-SNIPPET/u)).toBeInTheDocument();
  });

  it('cuts a long snippet to the limit with an ellipsis and leaves a short one alone', () => {
    render(<EvidenceViewer locale="en" bundle={bundle} t={(key) => key} maxSnippetChars={200} />);

    expect(screen.queryByText(/END-OF-SNIPPET/u)).toBeNull();
    const cut = screen.getByText(/^word word/u);
    expect(cut.textContent?.length).toBeLessThanOrEqual(201);
    expect(cut.textContent?.endsWith('…')).toBe(true);
    expect(screen.getByText('A short snippet')).toBeInTheDocument();
  });
});
