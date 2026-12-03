import { ACTION_DRAFT_THROTTLE } from '../../constants/workspace-action.constants';
import { WorkspaceActionController } from '../workspace-action.controller';

const read = (key: string, handler: unknown): unknown =>
  Reflect.getMetadata(key, handler as object);

describe('WorkspaceActionController throttling (rule 73: each draft costs a scan)', () => {
  it('has a sane per-user budget declared in one place', () => {
    expect(ACTION_DRAFT_THROTTLE.default.limit).toBeGreaterThanOrEqual(10);
    expect(ACTION_DRAFT_THROTTLE.default.limit).toBeLessThanOrEqual(60);
    expect(ACTION_DRAFT_THROTTLE.default.ttl).toBe(60_000);
  });

  it.each(['createDraft', 'editDraft'] as const)('%s carries that budget', (name) => {
    const handler = WorkspaceActionController.prototype[name];

    expect(read('THROTTLER:LIMITdefault', handler)).toBe(ACTION_DRAFT_THROTTLE.default.limit);
    expect(read('THROTTLER:TTLdefault', handler)).toBe(ACTION_DRAFT_THROTTLE.default.ttl);
  });

  it('leaves the read and decision routes on the service-wide budget', () => {
    for (const name of ['listActions', 'getAction', 'approve', 'reject', 'bulkApprove'] as const) {
      expect(
        read('THROTTLER:LIMITdefault', WorkspaceActionController.prototype[name]),
      ).toBeUndefined();
    }
  });
});
