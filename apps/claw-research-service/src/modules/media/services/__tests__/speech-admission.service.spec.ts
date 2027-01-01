import { describe, expect, it, vi } from 'vitest';

import { defaultGovernanceSettings } from '../../../governance/utilities/governance-settings.utility';
import { SPEECH_ITEM_MAX_COST_MICRO_USD } from '../../constants/media-speech.constants';
import { SpeechRefusal } from '../../enums/speech-refusal.enum';
import { ResearchMediaTranscriptionRepository } from '../../repositories/research-media-transcription.repository';
import { SpeechAdmissionService } from '../speech-admission.service';
import type { EntitlementsAdapter } from '@claw/shared-entitlements';
import type { ResearchGovernanceSettingsService } from '../../../governance/services/research-governance-settings.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const NOW = new Date('2026-12-01T12:00:00.000Z');

type Sums = Record<string, number | bigint | null>;

/** The six reads of `usageOf`, in the order the repository makes them. */
function fakePrisma(media: Sums[], ledger: Sums[]) {
  const created: Array<Record<string, unknown>> = [];
  const locks: unknown[] = [];
  const tx = {
    $executeRaw: vi.fn(async (_sql: TemplateStringsArray, key: unknown) => {
      locks.push(key);
    }),
    researchMediaTranscription: {
      aggregate: vi.fn(async () => ({ _sum: media.shift() ?? {} })),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return { id: 'job-1' };
      }),
    },
    researchCostEntry: { aggregate: vi.fn(async () => ({ _sum: ledger.shift() ?? {} })) },
  };
  const update = vi.fn(async () => ({}));
  const deleteMany = vi.fn(async () => ({ count: 2 }));
  const prisma = {
    $transaction: vi.fn(async (work: (client: typeof tx) => unknown) => work(tx)),
    researchMediaTranscription: { update, deleteMany },
  };
  return {
    prisma: prismaDouble(prisma),
    transaction: prisma.$transaction,
    created,
    locks,
    update,
    deleteMany,
  };
}

function harness(
  options: {
    media?: Sums[];
    ledger?: Sums[];
    minutes?: number;
    enabled?: boolean;
    entitlements?: () => Promise<unknown>;
  } = {},
) {
  const db = fakePrisma(options.media ?? [], options.ledger ?? []);
  const repository = new ResearchMediaTranscriptionRepository(db.prisma);
  const settings = {
    current: vi.fn(async () => ({
      settings: {
        ...defaultGovernanceSettings(),
        mediaTranscriptionEnabled: options.enabled ?? true,
      },
      plans: [
        {
          planSlug: 'pro',
          maxDepth: 4,
          monthlyDeepRuns: 1,
          monthlyBudgetMicroUsd: null,
          monthlyMediaMinutes: options.minutes ?? 60,
        },
      ],
    })),
  };
  const getEntitlements =
    options.entitlements ?? (async () => ({ isAdmin: false, plan: { slug: 'pro' } }));
  const service = new SpeechAdmissionService(
    settings as unknown as ResearchGovernanceSettingsService,
    repository,
    { getEntitlements } as unknown as EntitlementsAdapter,
  );
  return { service, db };
}

describe('SpeechAdmissionService with its record', () => {
  it('writes the hold under the platform lock and then the user lock', async () => {
    const h = harness();
    expect(await h.service.reserve('user-1', 'run-1', NOW)).toEqual({
      allowed: true,
      id: 'job-1',
      seconds: 600,
      maxCostMicroUsd: SPEECH_ITEM_MAX_COST_MICRO_USD,
    });
    expect(h.db.locks).toEqual(['research-media-speech', 'user-1']);
    expect(h.db.created[0]).toMatchObject({
      userId: 'user-1',
      runId: 'run-1',
      status: 'RUNNING',
      heldSeconds: 600,
      heldMicroUsd: BigInt(SPEECH_ITEM_MAX_COST_MICRO_USD),
    });
    // Counts and ids only: never an address or text.
    expect(JSON.stringify(Object.keys(h.db.created[0] ?? {}))).not.toMatch(/url|text|name/iu);
  });

  it('counts used and held seconds against the plan month', async () => {
    const h = harness({
      minutes: 10,
      media: [{ billedSeconds: 400 }, { heldSeconds: 190, heldMicroUsd: BigInt(0) }],
    });
    expect(await h.service.reserve('user-1', 'run-1', NOW)).toEqual({
      allowed: false,
      reason: SpeechRefusal.MONTH_USED,
    });
    expect(h.db.created).toHaveLength(0);
  });

  it('counts everyone’s spend and holds against the platform day', async () => {
    const h = harness({
      media: [{}, {}, { costMicroUsd: BigInt(900_000) }, { heldMicroUsd: BigInt(90_000) }],
    });
    expect(await h.service.reserve('user-1', 'run-1', NOW)).toEqual({
      allowed: false,
      reason: SpeechRefusal.PLATFORM_BUDGET,
    });
  });

  it.each([
    ['a plan with no minutes', { minutes: 0 }, SpeechRefusal.NOT_IN_PLAN],
    ['the switch off', { enabled: false }, SpeechRefusal.SWITCHED_OFF],
    [
      'auth-service not answering',
      { entitlements: () => Promise.reject(new Error('down')) },
      SpeechRefusal.PLAN_UNREADABLE,
    ],
    [
      'a plan with no row',
      { entitlements: async () => ({ isAdmin: false, plan: { slug: 'new-plan' } }) },
      SpeechRefusal.NOT_IN_PLAN,
    ],
  ])('refuses with %s and writes nothing', async (_name, options, reason) => {
    const h = harness(options);
    expect(await h.service.reserve('user-1', 'run-1', NOW)).toEqual({ allowed: false, reason });
    expect(h.db.created).toHaveLength(0);
  });

  it('refuses when the record cannot be written: an unrecorded spend is never started', async () => {
    const h = harness();
    h.db.transaction.mockRejectedValue(new Error('db down'));
    expect(await h.service.reserve('user-1', 'run-1', NOW)).toEqual({
      allowed: false,
      reason: SpeechRefusal.UNAVAILABLE,
    });
  });

  it('closes the record, releases the hold and sweeps old rows', async () => {
    const h = harness();
    await h.service.settle('job-1', {
      billedSeconds: 25,
      costMicroUsd: 258,
      costKnown: true,
      result: 'TRANSCRIBED',
      provider: 'GEMINI',
      model: 'flash-lite',
    });
    expect(h.db.update).toHaveBeenCalledWith({
      where: { id: 'job-1' },
      data: expect.objectContaining({
        status: 'FINISHED',
        heldSeconds: 0,
        heldMicroUsd: BigInt(0),
        billedSeconds: 25,
        costMicroUsd: BigInt(258),
      }),
    });
    expect(h.db.deleteMany).toHaveBeenCalled();
  });

  it('never throws when the record cannot be closed', async () => {
    const h = harness();
    h.db.update.mockRejectedValue(new Error('db down'));
    await expect(
      h.service.settle('job-1', {
        billedSeconds: 1,
        costMicroUsd: 1,
        costKnown: true,
        result: 'X',
        provider: null,
        model: null,
      }),
    ).resolves.toBeUndefined();
  });
});
