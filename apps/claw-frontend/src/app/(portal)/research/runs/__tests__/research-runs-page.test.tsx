import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ResearchRunsPage from '@/app/(portal)/research/runs/page';
import { RESEARCH_RUN_SNIPPET_PREVIEW_CHARS } from '@/constants/research.constants';
import { ResearchProviderSelectionMode } from '@/enums/research-provider-selection-mode.enum';
import type { ResearchEvidenceBundle, ResearchRun } from '@/types';

/** 30 runs of 20 evidence items with a 6 KB snippet each is what a real installation returns. */
const RUN_COUNT = 30;
const ITEMS_PER_RUN = 20;
const SNIPPET = `${'evidence '.repeat(700)}`;

function bundleOf(runIndex: number): ResearchEvidenceBundle {
  return {
    intent: 'many runs',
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
    items: Array.from({ length: ITEMS_PER_RUN }, (_, index) => ({
      id: `evidence-${String(runIndex)}-${String(index)}`,
      title: 'Source',
      url: `https://example.com/${String(runIndex)}/${String(index)}`,
      snippet: SNIPPET,
      source: 'example.com',
      providerKind: null,
      publishedAt: null,
      fetchedAt: null,
      confidence: 0.8,
    })),
    warnings: [],
    generatedAt: '2026-12-03T00:00:00.000Z',
    mode: 'standard',
  };
}

const runs = Array.from({ length: RUN_COUNT }, (_, index) => ({
  id: `run-${String(index)}`,
  workflow: 'web',
  status: 'COMPLETED',
  intent: 'many runs',
  startedAt: '2026-12-03T00:00:00.000Z',
  errorMessage: null,
  bundle: bundleOf(index),
})) as unknown as ResearchRun[];

vi.mock('@/hooks/research/use-research-runs', () => ({
  useResearchRuns: () => ({ runs, isLoading: false, isError: false }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string): string => key }),
}));

describe('the research runs page', () => {
  it('draws a preview of each snippet, not the whole of it, so thirty runs stay light on a phone', () => {
    const { container } = render(<ResearchRunsPage />);
    const wholeText = RUN_COUNT * ITEMS_PER_RUN * SNIPPET.length;
    const previewText = RUN_COUNT * ITEMS_PER_RUN * (RESEARCH_RUN_SNIPPET_PREVIEW_CHARS + 1);

    expect(container.textContent?.length).toBeLessThan(previewText + 200_000);
    expect(container.textContent?.length).toBeLessThan(wholeText / 3);
  });
});
