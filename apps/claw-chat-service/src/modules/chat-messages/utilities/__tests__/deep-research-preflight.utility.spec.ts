import { DeepResearchModelWarning } from '../../enums/deep-research-state.enum';
import type { PreflightNumbers } from '../../types/deep-research.types';
import { estimateReportTokens, modelWarnings } from '../deep-research-preflight.utility';

const numbers: PreflightNumbers = {
  reportWords: 4000,
  sectionOutputTokens: 6000,
  windowPercent: 60,
  sections: 8,
  evidenceTokensPerSection: 20_000,
  warnSmallContextTokens: 32_000,
  warnSmallOutputTokens: 4_096,
  warnSlowTokensPerSecond: 20,
};

describe('Deep research model check', () => {
  it('warns about a small window and a small output limit, each on its own', () => {
    expect(
      modelWarnings(
        { contextWindowTokens: 8_000, maxOutputTokens: 8_000, remainingTokens: null },
        numbers,
      ),
    ).toEqual([DeepResearchModelWarning.SMALL_CONTEXT]);
    expect(
      modelWarnings(
        { contextWindowTokens: 200_000, maxOutputTokens: 2_000, remainingTokens: null },
        numbers,
      ),
    ).toEqual([DeepResearchModelWarning.SMALL_OUTPUT]);
    expect(
      modelWarnings(
        { contextWindowTokens: 200_000, maxOutputTokens: 16_000, remainingTokens: null },
        numbers,
      ),
    ).toEqual([]);
  });

  it('says plainly when nothing is known about the model, instead of refusing', () => {
    expect(
      modelWarnings(
        { contextWindowTokens: null, maxOutputTokens: null, remainingTokens: null },
        numbers,
      ),
    ).toEqual([DeepResearchModelWarning.UNKNOWN_LIMITS]);
  });

  it('estimates fewer tokens for a model whose window is smaller than the assumed evidence', () => {
    const big = estimateReportTokens(
      { contextWindowTokens: 1_000_000, maxOutputTokens: 32_000, remainingTokens: null },
      numbers,
    );
    const small = estimateReportTokens(
      { contextWindowTokens: 16_000, maxOutputTokens: 4_000, remainingTokens: null },
      numbers,
    );
    expect(big).toBeGreaterThan(small);
    expect(small).toBeGreaterThan(numbers.reportWords);
  });
});
