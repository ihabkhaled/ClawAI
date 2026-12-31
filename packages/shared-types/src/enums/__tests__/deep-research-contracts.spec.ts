import { EventPattern } from '../../events/event-patterns';
import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  DeepResearchBillingKind,
  DeepResearchOwnershipLabel,
  DeepResearchReadRoute,
  DeepResearchSourceType,
} from '../deep-research.enum';

// Four services read these words from JSON and from the database, so a rename is a breaking change.
describe('Deep research shared contracts', () => {
  it('names its two events, one per price rule family (the end of a job is an audit line, not an event)', () => {
    expect(EventPattern.RESEARCH_DEEP_JOB_PRICED_SOURCES_READY).toBe(
      'research.deep_job.priced_sources_ready',
    );
    expect(EventPattern.RESEARCH_DEEP_JOB_SOURCES_READY).toBe('research.deep_job.sources_ready');
    expect(Object.keys(EventPattern)).not.toContain('RESEARCH_DEEP_JOB_FINISHED');
  });

  it('answers an admission with one of five outcomes, each refusal named', () => {
    expect(Object.values(DeepResearchAdmissionOutcome)).toEqual([
      'INCLUDED',
      'PAID',
      'EXEMPT',
      'NEEDS_CONSENT',
      'REFUSED',
    ]);
    expect(Object.values(DeepResearchAdmissionReason)).toEqual([
      'PLAN_OFF',
      'NO_CREDIT_OR_LIMIT',
      'EMAIL_NOT_VERIFIED',
      'ACCOUNT_TOO_NEW',
      'PLAN_UNREADABLE',
      'BUDGET_OUT_OF_RANGE',
    ]);
  });

  it('keeps the words the research database stores', () => {
    expect(Object.values(DeepResearchBillingKind)).toEqual(['INCLUDED', 'PAID', 'EXEMPT']);
    expect(Object.values(DeepResearchReadRoute)).toEqual([
      'LIVE',
      'FEED',
      'API',
      'VENDOR',
      'ARCHIVE',
      'SNIPPET',
    ]);
    expect(Object.values(DeepResearchOwnershipLabel)).toEqual([
      'STATE',
      'MAINSTREAM',
      'INDEPENDENT',
      'UNKNOWN',
    ]);
    expect(Object.values(DeepResearchSourceType)).toHaveLength(10);
  });
});
