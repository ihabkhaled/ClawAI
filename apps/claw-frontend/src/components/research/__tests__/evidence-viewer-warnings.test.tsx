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
  render(<EvidenceViewer locale="en" bundle={{ ...bundle, warnings }} t={(key) => key} />);
};

describe('EvidenceViewer warnings', () => {
  it.each([
    [
      `Fetch failed for ${url}: Invalid \`prisma.pageCache.upsert()\` invocation: Database error. Code: \`22021\`. Message: \`invalid byte sequence for encoding "UTF8": 0x00\``,
      'researchNotice.page.unread',
    ],
    [
      'Provider Firecrawl failed: Firecrawl search failed: HTTP 402',
      'researchNotice.search.sourceFailed',
    ],
    [
      'Provider Exa failed: connect ECONNREFUSED 10.0.0.4:443',
      'researchNotice.search.sourceFailed',
    ],
    [
      "Scrape failed for https://a.example: Cannot read properties of undefined (reading 'x')",
      'researchNotice.page.extractFailed',
    ],
    ['(data.data ?? []).map is not a function', 'research.evidence.warningGeneric'],
  ])('shows a translated sentence instead of the stored text: %s', (raw, key) => {
    stored([raw]);

    expect(screen.getByRole('listitem')).toHaveTextContent(key);
    expect(screen.queryByText(raw)).not.toBeInTheDocument();
    expect(screen.getByRole('listitem').textContent).not.toMatch(/Firecrawl|HTTP|prisma|ECONN/u);
  });

  it('shows the page address of a failed read left to right', () => {
    stored(['Fetch failed for https://a.example/x: The server answered HTTP 404.']);

    expect(screen.getByRole('listitem')).toHaveTextContent('researchNotice.page.notFound');
    expect(screen.getByText('https://a.example/x')).toHaveAttribute('dir', 'ltr');
  });

  it('wraps a long address inside the warning box', () => {
    stored([`Fetch failed for ${url}: It could not be processed.`]);

    expect(screen.getByRole('listitem')).toHaveClass('[overflow-wrap:anywhere]');
    expect(screen.getByRole('list').parentElement).toHaveClass('min-w-0', 'max-w-full');
  });

  it('gives a source address a finger-sized target', () => {
    render(
      <EvidenceViewer
        locale="en"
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
