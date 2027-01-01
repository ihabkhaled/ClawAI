import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { EntitlementsService } from '../../../entitlements/services/entitlements.service';
import { FileTryRefundService } from '../../../entitlements/services/file-try-refund.service';
import { SettledUsagePricingService } from '../../../entitlements/services/settled-usage-pricing.service';
import { UnbilledThinkingRepository } from '../../repositories/unbilled-thinking.repository';
import { FeatureUsageConsumptionService } from '../../services/feature-usage-consumption.service';
import { QuotaService } from '../../services/quota.service';
import { UnbilledThinkingService } from '../../services/unbilled-thinking.service';
import { QuotaInternalController } from '../quota-internal.controller';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 'test-token' }) },
}));

const BODY = {
  userId: 'user-1',
  provider: 'GEMINI',
  model: 'models/gemini-3-flash-preview',
  thinkingTokens: 3932,
  estimatedCostMicroUsd: 11_796,
  context: 'CHAT',
  answered: true,
};

describe('POST internal/quota/unbilled-thinking (ADR-267)', () => {
  const create = vi.fn(async () => ({}));
  const quota = { reserve: vi.fn(), finalize: vi.fn(), release: vi.fn() };
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [QuotaInternalController],
      providers: [
        UnbilledThinkingService,
        UnbilledThinkingRepository,
        // Only the new table exists here: touching any billing table would throw.
        { provide: PrismaService, useValue: prismaDouble({ unbilledThinkingRecord: { create } }) },
        { provide: QuotaService, useValue: quota },
        { provide: EntitlementsService, useValue: {} },
        { provide: FeatureUsageConsumptionService, useValue: {} },
        { provide: FileTryRefundService, useValue: {} },
        { provide: SettledUsagePricingService, useValue: { price: () => Promise.resolve(null) } },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/internal/quota/unbilled-thinking`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const post = (body: unknown, authorization?: string): Promise<Response> =>
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: JSON.stringify(body),
    });

  it('stores the record and moves no quota', async () => {
    const response = await post(BODY, 'Service test-token');

    expect(response.status).toBe(204);
    expect(create).toHaveBeenCalledWith({
      data: { ...BODY, estimatedCostMicroUsd: 11_796n },
    });
    expect(quota.reserve).not.toHaveBeenCalled();
    expect(quota.finalize).not.toHaveBeenCalled();
    expect(quota.release).not.toHaveBeenCalled();
  });

  it('keeps an unknown cost unknown, never zero', async () => {
    const response = await post({ ...BODY, estimatedCostMicroUsd: null }, 'Service test-token');

    expect(response.status).toBe(204);
    expect(create).toHaveBeenCalledWith({ data: { ...BODY, estimatedCostMicroUsd: null } });
  });

  it.each([
    ['no authorization', undefined],
    ['a user bearer token', 'Bearer test-token'],
    ['a wrong service token', 'Service wrong'],
  ])('refuses %s', async (_label, authorization) => {
    const response = await post(BODY, authorization);

    expect(response.status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['no user', { userId: '' }],
    ['negative tokens', { thinkingTokens: -5 }],
    ['zero tokens', { thinkingTokens: 0 }],
    ['fractional tokens', { thinkingTokens: 1.5 }],
    ['absurd tokens', { thinkingTokens: 10_000_001 }],
    ['a negative cost', { estimatedCostMicroUsd: -1 }],
    ['a long model', { model: 'm'.repeat(129) }],
    ['a long context', { context: 'c'.repeat(65) }],
    ['no answered flag', { answered: undefined }],
  ])('refuses %s', async (_label, change) => {
    const response = await post({ ...BODY, ...change }, 'Service test-token');

    expect(response.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it('is read by no billing, quota or statistics code', () => {
    const root = join(import.meta.dirname, '../../../..');
    const users = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .map((path) => path.replaceAll('\\', '/'))
      .filter((path) => path.endsWith('.ts'))
      .filter((path) => !path.startsWith('generated/') && !path.includes('__tests__'))
      .filter((path) =>
        /\.UnbilledThinkingRecord\b|unbilled_thinking_records/.test(
          // eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own source files
          readFileSync(join(root, path), 'utf8'),
        ),
      );

    // The second file only re-keys the rows to the erased-account placeholder (ADR-293); it never reads them.
    expect([...users].sort()).toEqual([
      'modules/quota/repositories/unbilled-thinking.repository.ts',
      'modules/users/repositories/user-erasure.repository.ts',
    ]);
  });
});
