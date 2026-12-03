import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { EvidenceViewer } from '@/components/research/evidence-viewer';
import { ResearchProviderSelectionMode } from '@/enums/research-provider-selection-mode.enum';
import type { ResearchEvidenceBundle } from '@/types';

const bundle: ResearchEvidenceBundle = {
  intent: 'labels',
  workflow: 'SEARCH_FETCH_EXTRACT',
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
  toolsUsed: ['web_search', 'search:exa', 'web_fetch', 'web_extract', 'scrape:article'],
  items: [
    {
      id: 'e1',
      title: 'Intel CEO responds...',
      url: 'https://a.example/news',
      snippet: 'He said: "no".',
      source: 'search',
      providerKind: 'OLLAMA_WEB',
      publishedAt: null,
      fetchedAt: null,
      confidence: 1,
    },
    {
      id: 'e2',
      title: 'معدل التضخم',
      url: 'https://b.example/x',
      snippet: 'تراجع المعدل.',
      source: 'fetch',
      providerKind: 'PLATFORM:arxiv',
      publishedAt: null,
      fetchedAt: null,
      confidence: 0.5,
    },
  ],
  warnings: [],
  generatedAt: '2026-12-03T00:00:00.000Z',
  mode: 'detailed',
};

const draw = (): ReturnType<typeof render> =>
  render(<EvidenceViewer locale="en" bundle={bundle} t={(key) => key} />);

describe('EvidenceViewer labels', () => {
  it('shows translated labels instead of stored codes', () => {
    const { container } = draw();

    expect(screen.getByText('research.runs.workflows.SEARCH_FETCH_EXTRACT')).toBeInTheDocument();
    expect(screen.getByText('researchNotice.modes.detailed')).toBeInTheDocument();
    expect(screen.getByText('researchNotice.sources.search')).toBeInTheDocument();
    expect(screen.getByText('researchNotice.sources.fetch')).toBeInTheDocument();
    expect(screen.getByText('• Ollama')).toBeInTheDocument();
    expect(screen.getByText('• arXiv')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(
      /SEARCH_FETCH_EXTRACT(?<!workflows\.SEARCH_FETCH_EXTRACT)|web_search|web_fetch|web_extract|scrape:|search:exa|OLLAMA_WEB|PLATFORM:/u,
    );
    expect(container.textContent).toContain(
      'researchNotice.tools.webSearch, researchNotice.tools.searchWith, researchNotice.tools.pageRead, and researchNotice.tools.extract',
    );
  });

  it('lays each title and snippet in its own direction and every address left to right', () => {
    draw();

    expect(screen.getByText('Intel CEO responds...')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('He said: "no".')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('معدل التضخم')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('تراجع المعدل.')).toHaveAttribute('dir', 'rtl');
    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveAttribute('dir', 'ltr');
    }
  });
});
