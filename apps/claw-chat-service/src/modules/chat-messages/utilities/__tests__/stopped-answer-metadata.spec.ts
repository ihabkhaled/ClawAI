import { buildStoppedMetaPart } from '../answer-outcome-metadata.utility';

describe('buildStoppedMetaPart', () => {
  it('marks a cancelled answer as stopped', () => {
    expect(buildStoppedMetaPart({ finishReason: 'cancelled' })).toEqual({ answerStopped: true });
  });

  it.each(['stop', 'length', undefined])('leaves a finished answer (%s) unmarked', (reason) => {
    expect(buildStoppedMetaPart({ finishReason: reason })).toEqual({});
  });
});
