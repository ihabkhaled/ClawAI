import { UserNotificationKind } from '../user-notification-kind.enum';

describe('UserNotificationKind', () => {
  it('keeps the three Thread lifecycle kinds', () => {
    expect(UserNotificationKind.THREAD_READY_FOR_REVIEW).toBe('THREAD_READY_FOR_REVIEW');
    expect(UserNotificationKind.THREAD_PUBLISHED).toBe('THREAD_PUBLISHED');
    expect(UserNotificationKind.THREAD_FAILED).toBe('THREAD_FAILED');
  });

  it('adds the community kinds with values equal to their names', () => {
    for (const kind of [
      'THREAD_COMMENTED',
      'THREAD_COMMENT_REPLIED',
      'THREAD_MENTIONED',
      'THREAD_REACTED',
      'THREAD_COMMENT_REACTED',
      'THREAD_CHANGE_REQUESTED',
      'THREAD_CHANGE_ACCEPTED',
      'THREAD_CHANGE_APPLIED',
      'THREAD_CHANGE_DECLINED',
    ] as const) {
      expect(UserNotificationKind[kind]).toBe(kind);
    }
  });

  it('adds the two background research kinds with values equal to their names', () => {
    for (const kind of ['DEEP_RESEARCH_READY', 'DEEP_RESEARCH_FAILED'] as const) {
      expect(UserNotificationKind[kind]).toBe(kind);
    }
  });

  it('adds the kind for a research job waiting for its owner', () => {
    expect(UserNotificationKind.DEEP_RESEARCH_NEEDS_ANSWER).toBe('DEEP_RESEARCH_NEEDS_ANSWER');
    expect(UserNotificationKind.DEEP_RESEARCH_EXPIRING).toBe('DEEP_RESEARCH_EXPIRING');
  });

  it('adds the admin out-of-credit kind for search providers', () => {
    expect(UserNotificationKind.SEARCH_PROVIDER_OUT_OF_CREDIT).toBe(
      'SEARCH_PROVIDER_OUT_OF_CREDIT',
    );
  });

  it('adds the admin kind for a video link fetch the plan refuses', () => {
    expect(UserNotificationKind.HIGHLIGHT_SOURCE_FETCH_LIMITED).toBe(
      'HIGHLIGHT_SOURCE_FETCH_LIMITED',
    );
  });

  it('has exactly twenty-three kinds, so a new one cannot slip in without a test and copy', () => {
    expect(Object.values(UserNotificationKind)).toHaveLength(23);
  });
});
