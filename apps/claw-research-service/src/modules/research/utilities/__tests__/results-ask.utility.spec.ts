import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { DEFAULT_RESEARCH_TUNABLES } from '../../../tunable-settings/utilities/research-tunables.utility';
import { resultsAskFor } from '../results-ask.utility';

const tunables = (search: number, fetch: number, extract: number) => ({
  ...DEFAULT_RESEARCH_TUNABLES,
  resultsPerProvider: { search, fetch, extract },
});

describe('resultsAskFor', () => {
  it('asks each mode for its registry number, ignoring a smaller number from the caller', () => {
    const t = tunables(10, 12, 14);
    expect(resultsAskFor(ResearchWorkflowKind.SEARCH_ONLY, 8, t)).toBe(10);
    expect(resultsAskFor(ResearchWorkflowKind.SEARCH_THEN_FETCH, 8, t)).toBe(12);
    expect(resultsAskFor(ResearchWorkflowKind.SEARCH_FETCH_EXTRACT, 6, t)).toBe(14);
  });

  it('asks extract for at least as many as search-only (chat used to ask 6 for extract, 8 for search)', () => {
    expect(resultsAskFor(ResearchWorkflowKind.SEARCH_FETCH_EXTRACT, 6, tunables(10, 10, 4))).toBe(
      10,
    );
    expect(
      resultsAskFor(
        ResearchWorkflowKind.SEARCH_FETCH_EXTRACT,
        undefined,
        DEFAULT_RESEARCH_TUNABLES,
      ),
    ).toBeGreaterThanOrEqual(
      resultsAskFor(ResearchWorkflowKind.SEARCH_ONLY, undefined, DEFAULT_RESEARCH_TUNABLES),
    );
  });

  it('keeps a larger number from the caller and never passes the DTO bound of 25', () => {
    expect(resultsAskFor(ResearchWorkflowKind.SEARCH_ONLY, 20, tunables(10, 10, 10))).toBe(20);
    expect(resultsAskFor(ResearchWorkflowKind.SEARCH_ONLY, undefined, tunables(25, 25, 25))).toBe(
      25,
    );
    expect(resultsAskFor(ResearchWorkflowKind.SEARCH_ONLY, 99, tunables(10, 10, 10))).toBe(25);
  });
});
