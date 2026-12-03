import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ResearchRunsPage from '@/app/(portal)/research/runs/page';
import { ResearchRunStatus, ResearchWorkflowKind } from '@/enums/research-run.enum';
import type { ResearchRun } from '@/types';

const STARTED_AT = '2026-11-27T19:03:06.000Z';

const runs = [
  {
    id: 'run-1',
    workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
    status: ResearchRunStatus.COMPLETED,
    intent: 'a question',
    startedAt: STARTED_AT,
    errorMessage: null,
    bundle: {},
  },
  {
    id: 'run-2',
    workflow: 'SOMETHING_NEWER',
    status: 'PAUSED',
    intent: 'another question',
    startedAt: STARTED_AT,
    errorMessage: null,
    bundle: {},
  },
] as unknown as ResearchRun[];

vi.mock('@/hooks/research/use-research-runs', () => ({
  useResearchRuns: () => ({ runs, isLoading: false, isError: false }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string): string => key, locale: 'de' }),
}));

describe('the research runs page names things for the reader', () => {
  it('translates the workflow and the status instead of printing the stored enum', () => {
    render(<ResearchRunsPage />);

    expect(screen.getByText('research.runs.workflows.SEARCH_THEN_FETCH')).toBeInTheDocument();
    expect(screen.getByText('research.runs.statuses.COMPLETED')).toBeInTheDocument();
    expect(screen.queryByText(ResearchWorkflowKind.SEARCH_THEN_FETCH)).not.toBeInTheDocument();
  });

  it('shows a value it does not know as the server sent it', () => {
    render(<ResearchRunsPage />);

    expect(screen.getByText('SOMETHING_NEWER')).toBeInTheDocument();
    expect(screen.getByText('PAUSED')).toBeInTheDocument();
  });

  it('writes the date in the language of the app, not of the browser', () => {
    render(<ResearchRunsPage />);
    const expected = new Intl.DateTimeFormat('de', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(STARTED_AT));

    expect(screen.getAllByText(expected)).toHaveLength(2);
  });
});
