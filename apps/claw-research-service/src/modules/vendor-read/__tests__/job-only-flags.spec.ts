import { jobOnlyFlagsOf } from '../utilities/job-only-flags.utility';

describe('jobOnlyFlagsOf', () => {
  it('a row with a read block is a platform read, job only', () => {
    expect(jobOnlyFlagsOf('GENERIC_HTTP', { read: { platform: 'X' } })).toEqual({
      deepResearchOnly: true,
      purpose: 'PLATFORM_READ',
    });
  });
  it('an actor row is job only', () => {
    expect(jobOnlyFlagsOf('ACTOR_RUN', {})).toEqual({ deepResearchOnly: true });
    expect(jobOnlyFlagsOf('ACTOR_RUN', 'nonsense')).toEqual({ deepResearchOnly: true });
  });
  it('an ordinary search row gets nothing forced', () => {
    expect(jobOnlyFlagsOf('GENERIC_HTTP', { mapping: {} })).toBeNull();
    expect(jobOnlyFlagsOf('BRAVE', undefined)).toBeNull();
  });
});
