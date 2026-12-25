import { HighlightErrorCode, PaygSurface } from '@claw/shared-types';

import { HighlightChargeKind, HighlightJobStatus } from '../../../../generated/prisma';
import { highlightCostSettings } from '../../../tunable-settings/settings/highlight-cost.settings';
import { HIGHLIGHT_PLATFORM_CHARGE_KEY_PREFIX } from '../../contracts/constants/highlight-platform-charge.constants';
import { HighlightPlatformChargeCategory } from '../../contracts/enums/highlight-platform-charge-category.enum';
import { highlightPlatformChargeKey } from '../../contracts/utilities/highlight-platform-charge.utility';
import { HIGHLIGHT_COST_CHARGE_KIND_PAID } from '../constants/highlight-cost-record.constants';
import { HighlightCostRecordSkip } from '../enums/highlight-cost-record-skip.enum';
import { HighlightCostRecordService } from '../services/highlight-cost-record.service';
import type { HighlightCostRecordRow } from '../types/highlight-cost-record.types';
import {
  highlightCostRequestId,
  isMonthStartRefusal,
  planHighlightCostRecord,
} from '../utilities/highlight-cost-record.utility';

const row = (overrides: Partial<HighlightCostRecordRow> = {}): HighlightCostRecordRow => ({
  id: 'c1',
  idempotencyKey: 'hl:job1:3:uuid',
  jobId: 'job1',
  provider: 'ANTHROPIC',
  model: 'm1',
  costMicroUsd: 1200n,
  succeeded: true,
  estimated: false,
  latencyMs: 40,
  absorbedUserId: null,
  unusableReply: false,
  createdAt: new Date('2026-12-20T10:00:00.000Z'),
  userId: 'u1',
  jobStatus: HighlightJobStatus.COMPLETED,
  failureCode: null,
  ...overrides,
});

describe('planHighlightCostRecord', () => {
  it('sends a known cost of a finished job', () => {
    expect(planHighlightCostRecord(row())).toEqual({
      send: true,
      userId: 'u1',
      costMicroUsd: 1200,
    });
  });

  it.each([
    [
      'a job that failed through our fault',
      {
        jobStatus: HighlightJobStatus.FAILED,
        failureCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
      },
      HighlightCostRecordSkip.OUR_FAULT,
    ],
    [
      'a failed job with no code',
      { jobStatus: HighlightJobStatus.FAILED },
      HighlightCostRecordSkip.OUR_FAULT,
    ],
    [
      'a deleted job that had failed through our fault',
      { jobStatus: null, failureCode: HighlightErrorCode.HIGHLIGHT_CAPACITY },
      HighlightCostRecordSkip.OUR_FAULT,
    ],
    [
      'a successful platform pick',
      { idempotencyKey: 'pick:hl:job1:2#u' },
      HighlightCostRecordSkip.SUCCESSFUL_PICK,
    ],
    ['an unknown cost', { costMicroUsd: null }, HighlightCostRecordSkip.COST_UNKNOWN],
    ['an estimate', { estimated: true }, HighlightCostRecordSkip.COST_UNKNOWN],
    [
      'a reservation nothing replaced',
      { succeeded: false, latencyMs: null },
      HighlightCostRecordSkip.COST_UNKNOWN,
    ],
    [
      'a reply our own limit cut off',
      { idempotencyKey: 'absorbed:x#u', absorbedUserId: 'u1', succeeded: false },
      HighlightCostRecordSkip.OUR_FAULT,
    ],
    ['a free call', { costMicroUsd: 0n }, HighlightCostRecordSkip.NO_COST],
    ['no account', { userId: null }, HighlightCostRecordSkip.NO_USER],
  ])('never sends %s', (_name, overrides, skip) => {
    expect(planHighlightCostRecord(row(overrides))).toEqual({ send: false, skip });
  });

  it.each([
    [
      'the caller caused the failure',
      {
        jobStatus: HighlightJobStatus.FAILED,
        failureCode: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
      },
    ],
    ['a cancelled job', { jobStatus: HighlightJobStatus.CANCELLED }],
    ['a deleted job', { jobStatus: null }],
    [
      "an unusable reply of the user's pick",
      {
        idempotencyKey: 'absorbed:x#u',
        absorbedUserId: 'u1',
        unusableReply: true,
        succeeded: false,
      },
    ],
    [
      'speech written with its final facts',
      { idempotencyKey: 'hl-stt-failed:job1:1:u', succeeded: false, latencyMs: null },
    ],
  ])('sends when %s', (_name, overrides) => {
    expect(planHighlightCostRecord(row(overrides)).send).toBe(true);
  });
});

describe('highlightCostRequestId', () => {
  it('prefixes the row key and hashes one that would pass 128 characters', () => {
    expect(highlightCostRequestId('hl:j:1:u')).toBe('live:hl:hl:j:1:u');
    const long = highlightCostRequestId('k'.repeat(200));
    expect(long.length).toBeLessThanOrEqual(128);
    expect(long).toBe(highlightCostRequestId('k'.repeat(200)));
    expect(long).not.toBe(highlightCostRequestId('k'.repeat(201)));
  });
});

describe('isMonthStartRefusal', () => {
  it('is only the first minutes of the month, for a cost of that month', () => {
    const now = new Date('2027-01-01T00:03:00.000Z');
    expect(isMonthStartRefusal(new Date('2027-01-01T00:01:00.000Z'), now)).toBe(true);
    expect(isMonthStartRefusal(new Date('2026-12-31T23:59:00.000Z'), now)).toBe(false);
    expect(isMonthStartRefusal(now, new Date('2027-01-02T00:03:00.000Z'))).toBe(false);
  });
});

function setup(answer: unknown, claimed = [row()]) {
  const rows = {
    claim: vi.fn().mockResolvedValue(claimed),
    markRecorded: vi.fn(),
    markSkipped: vi.fn(),
    coverByCredit: vi.fn().mockResolvedValue(0n),
  };
  const payg = { recordPlatformCost: vi.fn().mockResolvedValue(answer) };
  const settings = { get: (definition: { default: unknown }) => definition.default };
  const service = new HighlightCostRecordService(rows as never, payg as never, settings as never);
  return { service, rows, payg };
}

describe('HighlightCostRecordService', () => {
  it('claims with the registry numbers and sends the row once', async () => {
    const world = setup({ status: 'RECORDED' });
    await world.service.tick();
    const { batchSize, settleSeconds, retrySeconds } = highlightCostSettings.settings;
    expect(world.rows.claim).toHaveBeenCalledWith({
      take: batchSize.default,
      settleSeconds: settleSeconds.default,
      retrySeconds: retrySeconds.default,
    });
    expect(world.payg.recordPlatformCost).toHaveBeenCalledWith({
      userId: 'u1',
      requestId: 'live:hl:hl:job1:3:uuid',
      provider: 'ANTHROPIC',
      model: 'm1',
      surface: PaygSurface.HIGHLIGHT_STUDIO,
      costMicroUsd: 1200,
      occurredAt: new Date('2026-12-20T10:00:00.000Z'),
    });
    expect(world.rows.markRecorded).toHaveBeenCalledWith('c1');
  });

  it('counts an answer "already recorded" as done', async () => {
    const world = setup({ status: 'ALREADY_RECORDED' });
    await world.service.tick();
    expect(world.rows.markRecorded).toHaveBeenCalledWith('c1');
  });

  it('keeps the row when auth says to send it again', async () => {
    const world = setup({ status: 'KEEP', httpStatus: 503 });
    await world.service.tick();
    expect(world.rows.markRecorded).not.toHaveBeenCalled();
    expect(world.rows.markSkipped).not.toHaveBeenCalled();
  });

  it('marks a permanent refusal so it is not retried', async () => {
    const world = setup({ status: 'REFUSED', code: 'PLATFORM_COST_CONFLICT' });
    await world.service.tick();
    expect(world.rows.markSkipped).toHaveBeenCalledWith('c1', 'PLATFORM_COST_CONFLICT');
  });

  it('marks an unknown cost and sends nothing', async () => {
    const world = setup({ status: 'RECORDED' }, [row({ costMicroUsd: null })]);
    await world.service.tick();
    expect(world.payg.recordPlatformCost).not.toHaveBeenCalled();
    expect(world.rows.markSkipped).toHaveBeenCalledWith('c1', HighlightCostRecordSkip.COST_UNKNOWN);
  });

  it('never throws when the database is away', async () => {
    const world = setup({ status: 'RECORDED' });
    world.rows.claim.mockRejectedValue(new Error('db'));
    await expect(world.service.tick()).resolves.toBeUndefined();
  });
});

describe('which ledger rows paid a cost', () => {
  it('has an answer for every charge kind of the database', () => {
    expect(Object.keys(HIGHLIGHT_COST_CHARGE_KIND_PAID).sort()).toEqual(
      Object.values(HighlightChargeKind).sort(),
    );
  });

  it.each(Object.values(HighlightPlatformChargeCategory))(
    'keys every charged %s step under the prefix the paid sum reads',
    (category) => {
      expect(highlightPlatformChargeKey(category, 'r')).toMatch(/^hlx:..:r$/);
      expect(HIGHLIGHT_PLATFORM_CHARGE_KEY_PREFIX).toBe('hlx');
    },
  );
});
