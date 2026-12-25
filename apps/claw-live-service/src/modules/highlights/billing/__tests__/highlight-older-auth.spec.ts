// What live-service does when auth-service is older than `may-start` / `platform-cost`, or away: it starts
// NO new work (so it must not be deployed before auth) and keeps every unsent cost.
import { HttpStatus } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightJobStatus } from '../../../../generated/prisma';
import { testPaygMeter } from '../../../billing/__tests__/helpers/test-payg-meter.helper';
import { LiveStartGateManager } from '../../../billing/managers/live-start-gate.manager';
import { HighlightStartGateManager } from '../managers/highlight-start-gate.manager';
import { HighlightCostRecordService } from '../services/highlight-cost-record.service';

// Nest's answer for a route that does not exist, as auth's exception filter writes it: no error code.
const olderAuth = async (): Promise<Response> =>
  new Response(
    JSON.stringify({ statusCode: 404, message: 'Cannot POST /api/v1/internal/credit' }),
    {
      status: 404,
    },
  );
const authDown = async (): Promise<Response> => {
  throw new TypeError('fetch failed');
};

const row = {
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
  createdAt: new Date(),
  userId: 'u1',
  jobStatus: HighlightJobStatus.COMPLETED,
  failureCode: null,
};

describe.each([
  ['an auth-service without the routes (404)', olderAuth],
  ['an auth-service that is down', authDown],
])('%s', (_name, answer) => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(answer)));
  afterEach(() => vi.unstubAllGlobals());

  it('starts no new Highlight job and no new analysed Live session', async () => {
    const meter = testPaygMeter();
    await expect(new HighlightStartGateManager(meter).assertMayStart('u1')).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE,
    });
    await expect(new LiveStartGateManager(meter).assertMayStart('u1')).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
  });

  it('keeps the cost to send again: neither recorded nor skipped', async () => {
    const meter = testPaygMeter();
    const rows = {
      claim: vi.fn().mockResolvedValue([row]),
      markRecorded: vi.fn(),
      markSkipped: vi.fn(),
      coverByCredit: vi.fn().mockResolvedValue(0n),
    };
    const settings = { get: vi.fn().mockReturnValue(1) };

    await new HighlightCostRecordService(rows as never, meter, settings as never).tick();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(rows.markRecorded).not.toHaveBeenCalled();
    expect(rows.markSkipped).not.toHaveBeenCalled();
  });
});
