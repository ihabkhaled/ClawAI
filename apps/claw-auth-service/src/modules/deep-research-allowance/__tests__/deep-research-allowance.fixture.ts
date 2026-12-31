// An in-memory stand-in for the database and the wallet that keeps the two properties the service
// relies on: a unique (user, request id) key, and conditional updates that one caller wins. Each fake
// method awaits once before it acts, so parallel callers really interleave.
import { type Mock, vi } from 'vitest';
import { DeepResearchPriceLineKey, UserRole } from '@claw/shared-types';

import {
  DeepResearchAdmissionBilling,
  DeepResearchAdmissionState,
  FeatureUsageState,
  UserStatus,
} from '../../../generated/prisma';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { DEEP_RESEARCH_NO_FROZEN_TERMS } from '../constants/deep-research-price-policy.constants';
import { DeepResearchWalletActivation } from '../enums/deep-research-start-policy.enum';
import { DeepResearchAllowanceService } from '../services/deep-research-allowance.service';
import { DeepResearchPricePolicyService } from '../services/deep-research-price-policy.service';
import { DeepResearchSubjectService } from '../services/deep-research-subject.service';
import { DeepResearchWalletService } from '../services/deep-research-wallet.service';
import {
  type DeepResearchWalletEnd,
  type DeepResearchWalletStart,
} from '../types/deep-research-wallet.types';
import { type DeepResearchOptionSpec } from '../types/deep-research-quote.types';
import { chargedBillingOf } from '../utilities/deep-research-decision.utility';

export const HOUR = 60 * 60 * 1000;
export const NOW = new Date('2026-12-20T12:00:00.000Z');
export const DOLLAR = 1_000_000n;

type Row = {
  id: string;
  userId: string;
  requestId: string;
  billing: DeepResearchAdmissionBilling;
  state: DeepResearchAdmissionState;
  periodKey: string;
  size: string;
  attempt: number;
  tombstone: boolean;
  priceMicroUsd: bigint;
  chargedMicroUsd: bigint;
  refundedMicroUsd: bigint | null;
  budgetMicroUsd?: bigint | null;
  keepMicroUsd?: bigint | null;
  pricePolicyVersion: number | null;
  maxCostMicroUsd: bigint | null;
  grossMarginBps?: number | null;
  settleReason?: string | null;
  cancelledAt?: Date | null;
  featureUsageId: string | null;
  creditRequestId: string | null;
  createdAt: Date;
  claimedAt: Date;
  settledAt: Date | null;
};
type Line = {
  admissionId: string;
  attempt: number;
  lineKey: string;
  priceMicroUsd: bigint;
  plannedUnits: number;
  usedCostMicroUsd: bigint | null;
  usedMicroUsd: bigint | null;
  doneUnits: number | null;
  chargedMicroUsd: bigint | null;
};
type Usage = { id: string; userId: string; requestId: string; periodKey: string; state: string };

export type PlanSpec = {
  id?: string;
  limit?: number | null;
  size?: string;
  /** The plan's own price for a job above the count, micro-USD. */
  price?: number | null;
  isDefault?: boolean;
  isTrial?: boolean;
  unreadable?: boolean;
  /** The switch of the wallet rule; default on. null = nobody decided. */
  startAllowed?: boolean | null;
};
export type HarnessOptions = {
  plan?: PlanSpec;
  freePlan?: PlanSpec;
  role?: UserRole;
  emailVerified?: boolean;
  accountAgeHours?: number;
  creditMicroUsd?: bigint;
  settings?: Record<string, number | boolean>;
  suspended?: boolean;
  /** The price rules this image has; default = the real list. */
  implemented?: readonly number[];
};

/** The real service with another list: what a later release does by adding a version to the constant. */
export class PolicyServiceWith extends DeepResearchPricePolicyService {
  protected override readonly implemented: readonly number[];

  constructor(
    systemSettings: { find: (key: string) => Promise<unknown> },
    tunables: unknown,
    implemented: readonly number[],
  ) {
    super(systemSettings as never, tunables as never);
    this.implemented = implemented;
  }
}

/** Made-up options, as a later release would list the ones its search runs. */
export const TEST_OPTIONS: readonly DeepResearchOptionSpec[] = [
  { key: DeepResearchPriceLineKey.AUDIOVISUAL_VIDEO, plannedUnits: 10 },
  { key: DeepResearchPriceLineKey.EXTRA_LANGUAGES, plannedUnits: 4 },
];

export class WalletServiceWith extends DeepResearchWalletService {
  protected override readonly implementedOptions: readonly DeepResearchOptionSpec[] = TEST_OPTIONS;
}

async function tick(): Promise<void> {
  await Promise.resolve();
}

function planRow(spec: PlanSpec): Record<string, unknown> {
  return {
    id: spec.id ?? 'plan-1',
    isDefault: spec.isDefault ?? false,
    isTrial: spec.isTrial ?? false,
    ...(spec.unreadable
      ? {}
      : {
          deepResearchJobsPerMonth: spec.limit === undefined ? 5 : spec.limit,
          deepResearchJobSize: spec.size ?? 'STANDARD',
          deepResearchOveragePriceMicroUsd: spec.price ?? null,
          deepResearchStartAllowed: spec.startAllowed === undefined ? true : spec.startAllowed,
        }),
  };
}

type Fn<Args extends unknown[], Result> = Mock<(...args: Args) => Promise<Result>>;
type Hold = { userId: string; requestId: string; periodKey: string };
type Cap = { limit: number; where: { periodKey?: string } };
type ChargeInput = { creditRequestId: string; priceMicroUsd: bigint; userId: string };

/** What the specs reach into: the service and the fakes it was built on, with their call records. */
export type Harness = {
  service: DeepResearchAllowanceService;
  rows: Row[];
  lines: Line[];
  usages: Usage[];
  wallet: { available: bigint };
  charged: Map<string, bigint>;
  refunded: Set<string>;
  admissions: {
    tryClaim: Fn<[Record<string, unknown>], boolean>;
    markActive: Fn<[Row, Record<string, unknown>], boolean>;
    find: Fn<[string, string], Row | null>;
    dropClaim: Fn<[Row], void>;
  };
  usage: {
    reserveWithinCaps: Fn<[Hold, Cap[]], unknown>;
    release: Fn<[string], void>;
    consume: Fn<[string], void>;
  };
  credit: {
    availableMicroUsd: Fn<[], bigint>;
    charge: Fn<[ChargeInput], bigint | null>;
    refund: Fn<[{ creditRequestId: string }], { pending: boolean; refundedMicroUsd: bigint }>;
  };
  plans: { findEffectiveForUser: Fn<[], unknown> };
  setSetting: (key: string, value: number | boolean) => void;
  setRefundPending: (value: boolean) => void;
  /** The stored system settings, by key; put the cutover marker here. */
  systemSettings: Map<string, string>;
};

export function buildHarness(options: HarnessOptions = {}): Harness {
  const rows: Row[] = [];
  const lines: Line[] = [];
  const usages: Usage[] = [];
  const wallet = { available: options.creditMicroUsd ?? 0n };
  const charged = new Map<string, bigint>();
  const refunded = new Set<string>();
  const batches = new Map<string, bigint>();
  const settings = new Map<string, number | boolean>(Object.entries(options.settings ?? {}));
  let sequence = 0;
  let refundPending = false;

  const find = (userId: string, requestId: string): Row | undefined =>
    rows.find((r) => r.userId === userId && r.requestId === requestId);

  // The claim fence: still PENDING, same attempt, same claim time (the real repository's where clause).
  const ownedBy = (claim: Row): Row | undefined =>
    rows.find(
      (r) =>
        r.id === claim.id &&
        r.state === DeepResearchAdmissionState.PENDING &&
        r.attempt === claim.attempt &&
        r.claimedAt.getTime() === claim.claimedAt.getTime(),
    );

  const linesOf = (row: Pick<Row, 'id' | 'attempt'>): Line[] =>
    lines.filter((line) => line.admissionId === row.id && line.attempt === row.attempt);
  const chargedToday = (userId: string): bigint =>
    rows
      .filter(
        (r) =>
          r.userId === userId &&
          r.billing === DeepResearchAdmissionBilling.WALLET &&
          (r.state === DeepResearchAdmissionState.ACTIVE ||
            r.state === DeepResearchAdmissionState.CONSUMED),
      )
      .reduce((sum, r) => sum + r.chargedMicroUsd - (r.refundedMicroUsd ?? 0n), 0n);

  const admissions = {
    appliedTopUpCount: vi.fn(async () => {
      await tick();
      return 0;
    }),
    walletChargedToday: vi.fn(async (userId: string) => {
      await tick();
      return chargedToday(userId);
    }),
    // The real one holds a per-user lock and one transaction: no await after the first, so this is atomic too.
    activateWallet: vi.fn(
      async (
        claim: Row,
        data: { creditRequestId: string; chargedMicroUsd: bigint; start: DeepResearchWalletStart },
      ) => {
        await tick();
        const { start, ...charge } = data;
        if (chargedToday(claim.userId) + charge.chargedMicroUsd > start.dailyChargeCapMicroUsd) {
          return DeepResearchWalletActivation.OVER_DAILY_LIMIT;
        }
        const row = ownedBy(claim);
        if (row === undefined) return DeepResearchWalletActivation.LOST;
        Object.assign(row, {
          state: DeepResearchAdmissionState.ACTIVE,
          ...charge,
          ...start.terms,
        });
        for (const line of start.lines) {
          lines.push({
            admissionId: row.id,
            attempt: row.attempt,
            ...line,
            usedCostMicroUsd: null,
            usedMicroUsd: null,
            doneUnits: null,
            chargedMicroUsd: null,
          });
        }
        return DeepResearchWalletActivation.ACTIVE;
      },
    ),
    findPriceLines: vi.fn(async (row: Row) => {
      await tick();
      return { lines: linesOf(row), toppedUpMicroUsd: 0n };
    }),
    settleWallet: vi.fn(
      async (
        claim: Row,
        now: Date,
        endOf: (stored: Line[], toppedUp: bigint) => DeepResearchWalletEnd,
      ) => {
        await tick();
        const row = rows.find((r) => r.id === claim.id);
        if (row?.state !== DeepResearchAdmissionState.ACTIVE) return false;
        const end = endOf(linesOf(row), 0n);
        Object.assign(row, {
          state: DeepResearchAdmissionState.CONSUMED,
          settledAt: now,
          keepMicroUsd: end.keepMicroUsd,
          settleReason: end.settleReason,
          cancelledAt: end.cancelledAt,
        });
        for (const result of end.lines) {
          Object.assign(linesOf(row).find((line) => line.lineKey === result.lineKey) ?? {}, result);
        }
        return true;
      },
    ),
    find: vi.fn(async (userId: string, requestId: string) => {
      await tick();
      const row = find(userId, requestId);
      return row === undefined ? null : { ...row };
    }),
    tryClaim: vi.fn(async (input: Record<string, unknown>) => {
      await tick();
      if (find(input['userId'] as string, input['requestId'] as string)) return false;
      sequence += 1;
      rows.push({
        id: `adm-${String(sequence)}`,
        userId: input['userId'] as string,
        requestId: input['requestId'] as string,
        pricePolicyVersion: input['pricePolicyVersion'] as number | null,
        maxCostMicroUsd: null,
        billing: input['billing'] as DeepResearchAdmissionBilling,
        state: DeepResearchAdmissionState.PENDING,
        periodKey: input['periodKey'] as string,
        size: input['size'] as string,
        attempt: 0,
        tombstone: false,
        priceMicroUsd: input['priceMicroUsd'] as bigint,
        chargedMicroUsd: 0n,
        refundedMicroUsd: null,
        featureUsageId: null,
        creditRequestId: null,
        createdAt: input['now'] as Date,
        claimedAt: input['now'] as Date,
        settledAt: null,
      });
      return true;
    }),
    takeOver: vi.fn(async (row: Row, input: Record<string, unknown>) => {
      await tick();
      const live = rows.find((r) => r.id === row.id);
      if (
        live?.state !== row.state ||
        live.claimedAt.getTime() !== row.claimedAt.getTime() ||
        live.attempt !== row.attempt
      ) {
        return false;
      }
      const restart = live.state === DeepResearchAdmissionState.RELEASED;
      const newTerms = restart || live.pricePolicyVersion !== input['pricePolicyVersion'];
      Object.assign(live, {
        ...(newTerms ? DEEP_RESEARCH_NO_FROZEN_TERMS : {}),
        pricePolicyVersion: input['pricePolicyVersion'],
        state: DeepResearchAdmissionState.PENDING,
        billing: input['billing'],
        periodKey: input['periodKey'],
        size: input['size'],
        priceMicroUsd: input['priceMicroUsd'],
        claimedAt: input['now'],
        ...(restart
          ? {
              attempt: live.attempt + 1,
              featureUsageId: null,
              creditRequestId: null,
              chargedMicroUsd: 0n,
              refundedMicroUsd: null,
              settledAt: null,
            }
          : {}),
      });
      return true;
    }),
    abandonStale: vi.fn(async (row: Row, now: Date) => {
      await tick();
      const live = rows.find((r) => r.id === row.id);
      if (
        live?.state !== DeepResearchAdmissionState.PENDING ||
        live.claimedAt.getTime() !== row.claimedAt.getTime()
      ) {
        return false;
      }
      Object.assign(live, { state: DeepResearchAdmissionState.RELEASED, settledAt: now });
      return true;
    }),
    tombstone: vi.fn(async (input: { userId: string; requestId: string; now: Date }) => {
      await tick();
      if (find(input.userId, input.requestId)) return false;
      sequence += 1;
      rows.push({
        id: `adm-${String(sequence)}`,
        userId: input.userId,
        requestId: input.requestId,
        pricePolicyVersion: null,
        maxCostMicroUsd: null,
        billing: DeepResearchAdmissionBilling.INCLUDED,
        state: DeepResearchAdmissionState.RELEASED,
        periodKey: '',
        size: 'STANDARD',
        attempt: 0,
        tombstone: true,
        priceMicroUsd: 0n,
        chargedMicroUsd: 0n,
        refundedMicroUsd: null,
        featureUsageId: null,
        creditRequestId: null,
        createdAt: input.now,
        claimedAt: input.now,
        settledAt: input.now,
      });
      return true;
    }),
    markQuoted: vi.fn(async (claim: Row, price: bigint) => {
      await tick();
      const row = ownedBy(claim);
      if (row === undefined) return false;
      Object.assign(row, {
        state: DeepResearchAdmissionState.QUOTED,
        billing: chargedBillingOf(claim),
        priceMicroUsd: price,
      });
      return true;
    }),
    markActive: vi.fn(async (claim: Row, data: Record<string, unknown>) => {
      await tick();
      const row = ownedBy(claim);
      if (row === undefined) return false;
      Object.assign(row, {
        state: DeepResearchAdmissionState.ACTIVE,
        billing: data['billing'],
        featureUsageId: (data['featureUsageId'] as string | undefined) ?? null,
        creditRequestId: (data['creditRequestId'] as string | undefined) ?? null,
        chargedMicroUsd: (data['chargedMicroUsd'] as bigint | undefined) ?? 0n,
      });
      return true;
    }),
    dropClaim: vi.fn(async (claim: Row) => {
      await tick();
      const row = ownedBy(claim);
      if (row !== undefined) rows.splice(rows.indexOf(row), 1);
    }),
    settle: vi.fn(async (id: string, to: DeepResearchAdmissionState, now: Date) => {
      await tick();
      const row = rows.find((r) => r.id === id);
      if (row?.state !== DeepResearchAdmissionState.ACTIVE) return false;
      Object.assign(row, { state: to, settledAt: now });
      return true;
    }),
    settleBudget: vi.fn(
      async (claim: Row, now: Date, keepOf: (toppedUpMicroUsd: bigint) => bigint) => {
        await tick();
        const row = rows.find((r) => r.id === claim.id);
        if (row?.state !== DeepResearchAdmissionState.ACTIVE) return false;
        Object.assign(row, {
          state: DeepResearchAdmissionState.CONSUMED,
          settledAt: now,
          keepMicroUsd: keepOf(0n),
        });
        return true;
      },
    ),
    findTopUps: vi.fn(async () => {
      await tick();
      return [];
    }),
    recordRefund: vi.fn(async (id: string, amount: bigint) => {
      await tick();
      const row = rows.find((r) => r.id === id);
      if (row) row.refundedMicroUsd ??= amount;
    }),
    countMonth: vi.fn(async (userId: string, periodKey: string, billing: string) => {
      await tick();
      return rows.filter(
        (r) =>
          r.userId === userId &&
          r.periodKey === periodKey &&
          r.billing === billing &&
          (r.state === DeepResearchAdmissionState.ACTIVE ||
            r.state === DeepResearchAdmissionState.CONSUMED),
      ).length;
    }),
  };

  const counted = (u: Usage): boolean =>
    u.state === FeatureUsageState.RESERVED || u.state === FeatureUsageState.CONSUMED;
  const usage = {
    // The real one holds a per-user advisory lock: the body below has no await, so it is atomic too.
    reserveWithinCaps: vi.fn(
      async (
        hold: { userId: string; requestId: string; periodKey: string },
        caps: Array<{ limit: number; where: { periodKey?: string } }>,
      ) => {
        await tick();
        const existing = usages.find(
          (u) => u.userId === hold.userId && u.requestId === hold.requestId,
        );
        if (existing !== undefined && existing.state !== FeatureUsageState.RELEASED) {
          return { held: true, record: existing };
        }
        for (const cap of caps) {
          const used = usages.filter(
            (u) => u.userId === hold.userId && u.periodKey === cap.where.periodKey && counted(u),
          ).length;
          if (used >= cap.limit) return { held: false, used, cap };
        }
        if (existing) {
          existing.state = FeatureUsageState.RESERVED;
          return { held: true, record: existing };
        }
        const record = {
          id: `use-${String(usages.length + 1)}`,
          userId: hold.userId,
          requestId: hold.requestId,
          periodKey: hold.periodKey,
          state: FeatureUsageState.RESERVED as string,
        };
        usages.push(record);
        return { held: true, record };
      },
    ),
    findByRequest: vi.fn(async (where: { userId: string; requestId: string }) => {
      await tick();
      return (
        usages.find((u) => u.userId === where.userId && u.requestId === where.requestId) ?? null
      );
    }),
    countWhere: vi.fn(async (where: { userId: string; periodKey: string }) => {
      await tick();
      return usages.filter(
        (u) => u.userId === where.userId && u.periodKey === where.periodKey && counted(u),
      ).length;
    }),
    consume: vi.fn(async (id: string) => {
      await tick();
      const u = usages.find((x) => x.id === id);
      if (u?.state === FeatureUsageState.RESERVED) u.state = FeatureUsageState.CONSUMED;
    }),
    release: vi.fn(async (id: string) => {
      await tick();
      const u = usages.find((x) => x.id === id);
      if (u?.state === FeatureUsageState.RESERVED) u.state = FeatureUsageState.RELEASED;
    }),
  };

  const credit = {
    availableMicroUsd: vi.fn(async () => {
      await tick();
      return wallet.available;
    }),
    charge: vi.fn(
      async (input: { creditRequestId: string; priceMicroUsd: bigint; userId: string }) => {
        await tick();
        if (charged.has(input.creditRequestId)) return input.priceMicroUsd;
        if (wallet.available < input.priceMicroUsd) return null;
        wallet.available -= input.priceMicroUsd;
        charged.set(input.creditRequestId, input.priceMicroUsd);
        return input.priceMicroUsd;
      },
    ),
    refund: vi.fn(async (input: { creditRequestId: string }) => {
      await tick();
      if (refundPending) return { pending: true, refundedMicroUsd: 0n };
      const paid = charged.get(input.creditRequestId) ?? 0n;
      if (!refunded.has(input.creditRequestId)) {
        refunded.add(input.creditRequestId);
        wallet.available += paid;
      }
      return { pending: false, refundedMicroUsd: paid };
    }),
    // One batch per key, like the ledger's unique key.
    refundUnused: vi.fn(
      async (input: { creditRequestIds: string[]; batchKey: string; keepMicroUsd: bigint }) => {
        await tick();
        if (refundPending) return { pending: true, refundedMicroUsd: 0n };
        const paid = input.creditRequestIds.reduce((sum, id) => sum + (charged.get(id) ?? 0n), 0n);
        const back = batches.get(input.batchKey) ?? paid - input.keepMicroUsd;
        if (!batches.has(input.batchKey)) {
          batches.set(input.batchKey, back);
          wallet.available += back;
        }
        return { pending: false, refundedMicroUsd: back };
      },
    ),
  };

  const wallets = {
    getBalances: vi.fn(async () => {
      await tick();
      return { availableMicroUsd: wallet.available };
    }),
  };
  const created = new Date(NOW.getTime() - (options.accountAgeHours ?? 100) * HOUR);
  const users = {
    findUserById: vi.fn(async (id: string) => {
      await tick();
      return id === 'ghost'
        ? null
        : {
            id,
            role: options.role ?? UserRole.USER,
            status: options.suspended === true ? UserStatus.SUSPENDED : UserStatus.ACTIVE,
            emailVerifiedAt: options.emailVerified === false ? null : created,
            createdAt: created,
          };
    }),
  };
  const planSpec = options.plan ?? {};
  const plans = {
    findEffectiveForUser: vi.fn(async () => planRow(planSpec)),
    findDefault: vi.fn(async () =>
      planRow({ id: 'free', limit: 5, isDefault: true, ...options.freePlan }),
    ),
  };
  const tunables = {
    get: vi.fn(
      (setting: { key: string; default: number | boolean }) =>
        settings.get(setting.key) ?? setting.default,
    ),
  };
  const systemSettings = new Map<string, string>();
  const settingReader = {
    find: vi.fn(async (key: string) => {
      await tick();
      const value = systemSettings.get(key);
      return value === undefined ? null : { key, value };
    }),
  };
  const policies =
    options.implemented === undefined
      ? new DeepResearchPricePolicyService(settingReader as never, tunables as never)
      : new PolicyServiceWith(settingReader, tunables, options.implemented);
  const service = new DeepResearchAllowanceService(
    users as never,
    new DeepResearchSubjectService(users as never, plans as never),
    usage as never,
    admissions as never,
    credit as never,
    wallets as never,
    tunables as never,
    policies,
    new WalletServiceWith(tunables as never, credit as never, admissions as never),
    // No top-up exists here; deep-research-extension.postgres.spec.ts runs the real ones.
    { closeLeftovers: vi.fn(async () => Promise.resolve(false)) } as never,
  );
  return {
    service,
    systemSettings,
    rows,
    lines,
    usages,
    wallet,
    charged,
    refunded,
    admissions,
    usage,
    credit,
    plans,
    setSetting: (key: string, value: number | boolean) => {
      settings.set(key, value);
    },
    setRefundPending: (value: boolean) => {
      refundPending = value;
    },
  };
}

/** Turns the wallet rule on with made-up numbers: a quarter of the price is margin, 30% and 50% the two lines. */
export const WALLET_SETTINGS: Readonly<Record<string, number | boolean>> = {
  [authSettingsRegistry.settings.deepResearchWalletPolicyEnabled.key]: true,
  [authSettingsRegistry.settings.deepResearchGrossMarginBps.key]: 2500,
  [authSettingsRegistry.settings.deepResearchOptionVideoPriceMicroUsd.key]: 1_000_000,
  [authSettingsRegistry.settings.deepResearchOptionLanguagesPriceMicroUsd.key]: 1_000_000,
};

export const PRICE_KEY = authSettingsRegistry.settings.deepResearchOveragePriceMicroUsd.key;
export const AGE_KEY = authSettingsRegistry.settings.deepResearchFreeMinAccountAgeHours.key;

export function ask(
  requestId: string,
  confirmedPaid = false,
  userId = 'u1',
): { userId: string; requestId: string; confirmedPaid: boolean } {
  return { userId, requestId, confirmedPaid };
}
