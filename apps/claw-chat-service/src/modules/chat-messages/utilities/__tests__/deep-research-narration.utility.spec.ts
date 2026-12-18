import { narrationOf, narrationPart } from '../deep-research-narration.utility';

describe('what a job is doing now, in message keys', () => {
  it.each([
    ['PLANNING', 'deepResearch.stage.planning'],
    ['SEARCHING', 'deepResearch.stage.searching'],
    ['GAPS', 'deepResearch.stage.searching'],
    ['READING', 'deepResearch.stage.reading'],
    ['NOTES', 'deepResearch.stage.noting'],
    ['WRITING', 'deepResearch.stage.writing'],
  ])('says %s with %s', (stage, key) => {
    expect(narrationOf(stage)).toEqual({ key });
  });

  it('carries counters, and says nothing for a finished or unknown stage', () => {
    expect(narrationOf('WRITING', { done: 2, total: 6 })).toEqual({
      key: 'deepResearch.stage.writing',
      params: { done: 2, total: 6 },
    });
    expect(narrationOf('DONE')).toBeNull();
    expect(narrationOf(null)).toBeNull();
    expect(narrationPart('whatever')).toEqual({});
  });
});
