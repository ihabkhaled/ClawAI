import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { contextSummaryOf, deepResearchSuggestionPart } from '../deep-research-suggestion.utility';

const question =
  'Please run deep research on how the three biggest ports changed their cargo handling in the last ten years.';

describe('Deep research suggestion (AUTO only, never a start)', () => {
  it('flags an AUTO question that asks for an in-depth study', () => {
    expect(
      deepResearchSuggestionPart({ enabled: true, researchMode: ResearchMode.AUTO, question }),
    ).toEqual({
      deepResearchSuggestion: { suggested: true },
    });
  });

  it.each([
    ['the switch is off', { enabled: false, researchMode: ResearchMode.AUTO, question }],
    [
      'the user picked a mode themselves',
      { enabled: true, researchMode: ResearchMode.SEARCH, question },
    ],
    ['no mode was stored', { enabled: true, researchMode: undefined, question }],
    [
      'the question is short',
      { enabled: true, researchMode: ResearchMode.AUTO, question: 'deep research on cats' },
    ],
    [
      'the question does not ask for a study',
      {
        enabled: true,
        researchMode: ResearchMode.AUTO,
        question: 'What is the weather going to be like in Cairo tomorrow afternoon, roughly?',
      },
    ],
  ])('stays quiet when %s', (_name, input) => {
    expect(deepResearchSuggestionPart(input)).toEqual({});
  });

  it('builds a short context from the last few turns only', () => {
    const turns = Array.from({ length: 9 }, (_v, i) => ({
      role: i % 2 === 0 ? 'USER' : 'ASSISTANT',
      content: `m${String(i)}${'x'.repeat(900)}`,
    }));
    const summary = contextSummaryOf(turns) ?? '';
    expect(summary.split('\n')).toHaveLength(4);
    expect(summary).toContain('m8');
    expect(summary).not.toContain('m4');
    expect(summary.length).toBeLessThan(2400);
    expect(contextSummaryOf([])).toBeUndefined();
  });
});
