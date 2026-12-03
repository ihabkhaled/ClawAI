import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { EvidenceViewer } from '@/components/research/evidence-viewer';
import { ResearchProviderSelectionMode } from '@/enums/research-provider-selection-mode.enum';
import type { ResearchEvidenceBundle } from '@/types';

const url = `https://buy.example.com/api/system/files/${'zta_unbroken'.repeat(12)}.pdf`;

const bundle: ResearchEvidenceBundle = {
  intent: 'warnings',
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
  items: [],
  warnings: [],
  generatedAt: '2026-12-03T00:00:00.000Z',
  mode: 'standard',
};

const stored = (warnings: string[]): void => {
  render(<EvidenceViewer bundle={{ ...bundle, warnings }} t={(key) => key} />);
};

describe('EvidenceViewer warnings', () => {
  it.each([
    `Fetch failed for ${url}: Invalid \`prisma.pageCache.upsert()\` invocation: Database error. Code: \`22021\`. Message: \`invalid byte sequence for encoding "UTF8": 0x00\``,
    'Provider Firecrawl failed: (data.data ?? []).map is not a function',
    'Provider Exa failed: connect ECONNREFUSED 10.0.0.4:443',
    'Provider Exa failed: fetch failed',
    "Scrape failed for https://a.example: Cannot read properties of undefined (reading 'x')",
  ])('shows a translated sentence instead of the raw text of an old row: %s', (raw) => {
    stored([raw]);

    expect(screen.getByRole('listitem')).toHaveTextContent('research.evidence.warningGeneric');
    expect(screen.queryByText(raw)).not.toBeInTheDocument();
  });

  it.each([
    'Combined results from 3 providers: Exa.AI, Google Search, Ollama Web Search',
    'Fetch failed for https://a.example/x: The server answered HTTP 404.',
    'Provider Exa failed: It could not be processed.',
    'Search results were withheld because the returned pages were too weakly matched to the request: "database error".',
  ])('keeps a readable warning as it is: %s', (warning) => {
    stored([warning]);

    expect(screen.getByRole('listitem')).toHaveTextContent(warning);
  });

  it('wraps a long address inside the warning box', () => {
    stored([`Fetch failed for ${url}: It could not be processed.`]);

    expect(screen.getByRole('listitem')).toHaveClass('[overflow-wrap:anywhere]');
    expect(screen.getByRole('list').parentElement).toHaveClass('min-w-0', 'max-w-full');
  });

  it('gives a source address a finger-sized target', () => {
    render(
      <EvidenceViewer
        bundle={{
          ...bundle,
          items: [
            {
              id: 'e1',
              title: 'T',
              url,
              snippet: 's',
              source: 'search',
              providerKind: null,
              publishedAt: null,
              fetchedAt: null,
              confidence: 0.5,
            },
          ],
        }}
        t={(key) => key}
      />,
    );

    expect(screen.getByRole('link')).toHaveClass('touch:min-h-11', 'touch:items-center');
  });
});
