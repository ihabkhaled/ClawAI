import { type Mock, vi } from 'vitest';
import { ClientSurface, PaygSurface } from '@claw/shared-types';

import { reserveCreditSchema } from '../../../credit/dto/credit-internal.dto';
import { toCreditReserveInput } from '../../../credit/utilities/credit-request.utility';
import { buildCreditReservationInput } from '../../../credit/utilities/credit-reservation.utility';
import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type AuthMetricsService } from '../../../metrics/services/auth-metrics.service';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { finalizeQuotaSchema } from '../../dto/quota.dto';
import { type TokenLedgerRepository } from '../../repositories/token-ledger.repository';
import { WeightedUsageRepository } from '../../repositories/weighted-usage.repository';
import { QuotaService } from '../quota.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/** Every usage row carries the app that made the call, when chat-service says which. */
describe('weighted_usage_records.client_kind', () => {
  const reserveBody = {
    userId: 'u1',
    requestId: 'r1',
    provider: 'GEMINI',
    model: 'gemini-2.5-flash',
    surface: PaygSurface.CODING_AGENT,
    promptTokens: 10,
    cachedPromptTokens: 0,
    requestedMaxOutputTokens: 100,
  };
  const finalizeBody = {
    userId: 'u1',
    estimatedTokens: 0,
    inputTokens: 10,
    outputTokens: 5,
    provider: 'GEMINI',
    model: 'gemini-2.5-flash',
  };

  it('carries the client of a credit reservation onto its usage row', () => {
    const dto = reserveCreditSchema.parse({ ...reserveBody, clientKind: 'CLI' });
    const row = buildCreditReservationInput(toCreditReserveInput(dto), {
      grantMicroUsd: 0n,
      purchasedMicroUsd: 0n,
    });

    expect(row.clientKind).toBe(ClientSurface.CLI);
  });

  it('accepts an older chat-service that says nothing', () => {
    expect(reserveCreditSchema.safeParse(reserveBody).success).toBe(true);
    expect(finalizeQuotaSchema.safeParse(finalizeBody).success).toBe(true);
    expect(toCreditReserveInput(reserveCreditSchema.parse(reserveBody)).clientKind).toBeUndefined();
  });

  // Analytics must never refuse money: a value from a newer chat-service is dropped.
  it.each(['JETBRAINS', 7, null])(
    'never refuses a reservation or a quota record over an unrecognised client (%s)',
    (clientKind) => {
      const reserve = reserveCreditSchema.safeParse({ ...reserveBody, clientKind });
      const finalize = finalizeQuotaSchema.safeParse({ ...finalizeBody, clientKind });

      expect(reserve.success && reserve.data.clientKind).toBeUndefined();
      expect(reserve.success).toBe(true);
      expect(finalize.success).toBe(true);
      expect(finalize.success && finalize.data.clientKind).toBeUndefined();
    },
  );

  describe('repository', () => {
    let create: Mock;
    let repo: WeightedUsageRepository;

    beforeEach(() => {
      create = vi.fn().mockResolvedValue({});
      repo = new WeightedUsageRepository(
        prismaDouble({
          weightedUsageRecord: { create },
        }),
      );
    });

    const settled = {
      userId: 'u1',
      planId: null,
      provider: 'GEMINI',
      model: 'm',
      rawInputTokens: 1,
      rawOutputTokens: 1,
      weightedTokens: 2,
      dayKey: '2026-11-30',
      weekKey: '2026-W49',
      monthKey: '2026-11',
    };

    it.each([
      [ClientSurface.VSCODE, ClientSurface.VSCODE],
      [ClientSurface.UNKNOWN, null],
      [undefined, null],
    ])('stores %s as %s on an attribution row', async (clientKind, stored) => {
      await repo.recordSettledUsage({ ...settled, clientKind });

      expect(create.mock.calls[0]?.[0].data.clientKind).toBe(stored);
    });

    it('stores the client on a credit hold row', async () => {
      await repo.createReservation({
        reservationId: 'h1',
        input: {
          ...buildCreditReservationInput(
            toCreditReserveInput(reserveCreditSchema.parse({ ...reserveBody, clientKind: 'WEB' })),
            { grantMicroUsd: 0n, purchasedMicroUsd: 0n },
          ),
        },
        dayKey: '2026-11-30',
        weekKey: '2026-W49',
        monthKey: '2026-11',
      });

      expect(create.mock.calls[0]?.[0].data.clientKind).toBe(ClientSurface.WEB);
    });
  });

  describe('quota finalize', () => {
    let recordSettledUsage: Mock;
    let recordModelRequest: Mock;
    let service: QuotaService;

    beforeEach(() => {
      recordSettledUsage = vi.fn();
      recordModelRequest = vi.fn();
      service = new QuotaService(
        {
          getClient: () => ({ incrby: vi.fn().mockResolvedValue(1), expire: vi.fn() }),
        } as unknown as RedisService,
        { addUsage: vi.fn() } as unknown as TokenLedgerRepository,
        { recordSettledUsage } as unknown as WeightedUsageRepository,
        createDefaultSettingsReader(),
        { recordModelRequest } as unknown as AuthMetricsService,
      );
    });

    it('writes the client on the attribution row and counts the request by client', async () => {
      await service.finalize({
        userId: 'u1',
        planId: null,
        reservationId: '',
        estimate: 0,
        actualTotalTokens: 15,
        inputTokens: 10,
        outputTokens: 5,
        provider: 'GEMINI',
        model: 'm',
        clientKind: ClientSurface.VSCODE,
      });

      expect(recordSettledUsage).toHaveBeenCalledWith(
        expect.objectContaining({ clientKind: ClientSurface.VSCODE }),
      );
      expect(recordModelRequest).toHaveBeenCalledWith(ClientSurface.VSCODE);
    });
  });
});
