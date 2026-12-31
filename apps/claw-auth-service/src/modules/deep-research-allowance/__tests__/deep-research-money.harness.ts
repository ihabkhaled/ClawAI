// The real allowance code on a real PostgreSQL and a real Redis: the real credit wallet, ledger,
// reservation manager and refund path, the real plan catalogue seeder and the real admission repository.
// Only the things that are not money are replaced: the rate and connector clients (a fixed price needs
// neither), the event bus, and the tunable reader (so a price can change between two calls).
//
// The databases are throwaway containers started here (names start with `drmoney-`) or the ones named by
// DEEP_RESEARCH_MATRIX_PG_URL and DEEP_RESEARCH_MATRIX_REDIS_URL. Nothing else is ever touched.
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { PrismaPg } from '@prisma/adapter-pg';
import { PAYG_ENABLED_SETTING_KEY } from '@claw/shared-constants';
import { PaygBillingMode, UserRole } from '@claw/shared-types';
import { Logger } from '@nestjs/common';
import Redis from 'ioredis';

import { CreditLedgerKind, PrismaClient, UserStatus } from '../../../generated/prisma';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { AuthRepository } from '../../auth/repositories/auth.repository';
import { CreditReservationManager } from '../../credit/managers/credit-reservation.manager';
import { CreditLedgerRepository } from '../../credit/repositories/credit-ledger.repository';
import { CreditWalletRepository } from '../../credit/repositories/credit-wallet.repository';
import { CreditDebitLookupService } from '../../credit/services/credit-debit-lookup.service';
import { CreditGrantService } from '../../credit/services/credit-grant.service';
import { CreditJobRefundService } from '../../credit/services/credit-job-refund.service';
import { CreditWalletService } from '../../credit/services/credit-wallet.service';
import { PlanBillingRepository } from '../../plans/repositories/plan-billing.repository';
import { PlansRepository } from '../../plans/repositories/plans.repository';
import { FeatureUsageRepository } from '../../quota/repositories/feature-usage.repository';
import { WeightedUsageRepository } from '../../quota/repositories/weighted-usage.repository';
import { SystemSettingRepository } from '../../system-settings/repositories/system-setting.repository';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import { DeepResearchAdmissionRepository } from '../repositories/deep-research-admission.repository';
import { DeepResearchExtensionRepository } from '../repositories/deep-research-extension.repository';
import { DeepResearchAllowanceService } from '../services/deep-research-allowance.service';
import { DeepResearchCreditService } from '../services/deep-research-credit.service';
import { DeepResearchExtensionService } from '../services/deep-research-extension.service';
import { DeepResearchSubjectService } from '../services/deep-research-subject.service';
import { DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES } from '../constants/deep-research-price-policy.constants';
import { PolicyServiceWith, WalletServiceWith } from './deep-research-allowance.fixture';

const run = promisify(execFile);
const AUTH_ROOT = join(__dirname, '..', '..', '..', '..');
const nodeRequire = createRequire(__filename);

export const DOLLAR = 1_000_000n;
export const DAY_MS = 24 * 60 * 60 * 1000;

export type MoneyStack = {
  prisma: PrismaClient;
  redis: Redis;
  /** Builds a service whose price setting is `settings` (live: change the object between calls). */
  build: (
    settings?: Record<string, number | boolean>,
    /** The price rules the image has; default = the real list. */
    implemented?: readonly number[],
  ) => DeepResearchAllowanceService;
  /** The top-ups of the same rules; `build` gives the allowance service that settles them. */
  buildExtensions: (
    settings?: Record<string, number | boolean>,
    implemented?: readonly number[],
  ) => DeepResearchExtensionService;
  wallets: CreditWalletService;
  grants: CreditGrantService;
  /** Takes a charge the way an admission or a top-up does. */
  credit: DeepResearchCreditService;
  stop: () => Promise<void>;
};

type Parts = {
  tunables: { get: (setting: { key: string; default: number }) => unknown };
  admissions: DeepResearchAdmissionRepository;
  policies: PolicyServiceWith;
  walletRule: WalletServiceWith;
  extensions: DeepResearchExtensionService;
};

export type StackUrls = { pg: string; redis: string; owned: string[] };

/** True when a docker daemon answers. A box without one skips the whole matrix. */
export function dockerAvailable(): boolean {
  try {
    execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], {
      stdio: 'ignore',
      timeout: 15_000,
    });
    return true;
  } catch {
    return false;
  }
}

/** Starts the throwaway containers (or adopts the URLs given) and applies every auth migration. */
export async function startDatabases(): Promise<StackUrls> {
  const given = {
    pg: process.env['DEEP_RESEARCH_MATRIX_PG_URL'],
    redis: process.env['DEEP_RESEARCH_MATRIX_REDIS_URL'],
  };
  if (given.pg !== undefined && given.redis !== undefined) {
    return { pg: given.pg, redis: given.redis, owned: [] };
  }
  const tag = randomUUID().slice(0, 8);
  const pgName = `drmoney-pg-${tag}`;
  const redisName = `drmoney-redis-${tag}`;
  const started = async (name: string, args: string[]): Promise<string> => {
    await run('docker', [
      'run',
      '-d',
      '--name',
      name,
      '-p',
      `127.0.0.1::${args[0]}`,
      ...args.slice(1),
    ]);
    const { stdout } = await run('docker', ['port', name, (args[0] ?? '').split('/')[0] ?? '']);
    return /:(\d+)\s*$/m.exec(stdout.trim().split('\n')[0] ?? '')?.[1] ?? '';
  };
  const pgPort = await started(pgName, [
    '5432',
    '-e',
    'POSTGRES_PASSWORD=drmoney',
    '-e',
    'POSTGRES_DB=drmoney',
    'postgres:16-alpine',
  ]);
  const redisPort = await started(redisName, ['6379', 'redis:7-alpine']);
  const pg = `postgresql://postgres:drmoney@127.0.0.1:${pgPort}/drmoney`;
  const redis = `redis://127.0.0.1:${redisPort}`;
  await waitFor(async () => {
    await run('docker', ['exec', pgName, 'pg_isready', '-U', 'postgres', '-d', 'drmoney']);
  });
  // pg_isready answers before the init restart finishes; one query proves the server is really up.
  await waitFor(async () => {
    await run('docker', [
      'exec',
      pgName,
      'psql',
      '-U',
      'postgres',
      '-d',
      'drmoney',
      '-c',
      'select 1',
    ]);
  });
  await run('npx', ['prisma7', 'migrate', 'deploy'], {
    cwd: AUTH_ROOT,
    env: { ...process.env, AUTH_DATABASE_URL: pg },
    shell: process.platform === 'win32',
    timeout: 240_000,
  });
  return { pg, redis, owned: [pgName, redisName] };
}

async function waitFor(probe: () => Promise<void>): Promise<void> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      await probe();
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

export async function openStack(urls: StackUrls): Promise<MoneyStack> {
  Logger.overrideLogger(false);
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: urls.pg }) });
  const redis = new Redis(urls.redis, { maxRetriesPerRequest: 3 });
  await redis.flushall();
  await prisma.systemSetting.upsert({
    where: { key: PAYG_ENABLED_SETTING_KEY },
    create: { key: PAYG_ENABLED_SETTING_KEY, value: 'true' },
    update: { value: 'true' },
  });
  // The seven real plans, with their real Deep research numbers and real monthly prices.
  const seeder = nodeRequire('../../../../prisma/seeders/plan-catalog.seeder.cjs') as {
    run: (client: PrismaClient) => Promise<unknown>;
  };
  const quiet = console.warn;
  console.warn = () => {};
  try {
    await seeder.run(prisma);
  } finally {
    console.warn = quiet;
  }

  const p = prisma as never;
  const walletRepo = new CreditWalletRepository(p);
  const wallets = new CreditWalletService(walletRepo);
  const plans = new PlansRepository(p);
  const events = {
    publishGrantRenewed: async () => Promise.resolve(),
    publishBalanceState: async () => Promise.resolve(),
  } as never;
  const grants = new CreditGrantService(
    wallets,
    walletRepo,
    plans,
    new PlanBillingRepository(p),
    events,
  );
  const ledger = new CreditLedgerRepository(p);
  const settingService = new SystemSettingService(new SystemSettingRepository(p));
  const users = new AuthRepository(p);
  const unused = {} as never;
  const reservations = new CreditReservationManager(
    new RedisService(redis),
    wallets,
    grants,
    unused,
    unused,
    settingService,
    new WeightedUsageRepository(p),
    users,
    events,
    ledger,
    unused,
    { resolve: async () => Promise.resolve(PaygBillingMode.PAYG) } as never,
    { settleForReservation: async () => Promise.resolve() } as never,
    unused,
    { get: (setting: { default: number }) => setting.default } as never,
    { book: async () => Promise.resolve(null) } as never,
    {
      assertUnderCeiling: async () => Promise.resolve(),
      isReached: async () => Promise.resolve(false),
      isTokenWindowShort: async () => Promise.resolve(false),
    } as never,
  );
  const credit = new DeepResearchCreditService(
    reservations,
    grants,
    new CreditJobRefundService(ledger, wallets),
    new CreditDebitLookupService(ledger),
    settingService,
  );
  const subjects = new DeepResearchSubjectService(users, plans);
  const parts = (
    settings: Record<string, number | boolean>,
    implemented: readonly number[],
  ): Parts => {
    const tunables = {
      get: (setting: { key: string; default: number }) => settings[setting.key] ?? setting.default,
    };
    const admissions = new DeepResearchAdmissionRepository(p);
    const policies = new PolicyServiceWith(settingService, tunables, implemented);
    const walletRule = new WalletServiceWith(tunables as never, credit, admissions);
    const extensions = new DeepResearchExtensionService(
      admissions,
      new DeepResearchExtensionRepository(p, admissions),
      credit,
      policies,
      walletRule,
      tunables as never,
      subjects,
    );
    return { tunables, admissions, policies, walletRule, extensions };
  };
  const buildExtensions: MoneyStack['buildExtensions'] = (
    settings = {},
    implemented = DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES,
  ) => parts(settings, implemented).extensions;
  const build: MoneyStack['build'] = (
    settings = {},
    implemented = DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES,
  ) => {
    const { tunables, admissions, policies, walletRule, extensions } = parts(settings, implemented);
    return new DeepResearchAllowanceService(
      users,
      subjects,
      new FeatureUsageRepository(p),
      admissions,
      credit,
      wallets,
      tunables as never,
      policies,
      walletRule,
      extensions,
    );
  };
  return {
    prisma,
    redis,
    build,
    buildExtensions,
    wallets,
    grants,
    credit,
    stop: async () => {
      await prisma.$disconnect();
      redis.disconnect();
    },
  };
}

export async function removeContainers(names: string[]): Promise<void> {
  for (const name of names) {
    try {
      await run('docker', ['rm', '-f', '-v', name]);
    } catch {
      // Already gone.
    }
  }
}

export type NewUser = { admin?: boolean; verified?: boolean; ageDays?: number };

/** A user whose account is old enough and verified, unless the test says otherwise. */
export async function createUser(stack: MoneyStack, options: NewUser = {}): Promise<string> {
  const id = `mm-${randomUUID()}`;
  await stack.prisma.user.create({
    data: {
      id,
      email: `${id}@example.test`,
      username: id,
      passwordHash: 'x',
      role: options.admin === true ? UserRole.ADMIN : UserRole.USER,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: options.verified === false ? null : new Date(),
      createdAt: new Date(Date.now() - (options.ageDays ?? 3) * DAY_MS),
    },
  });
  return id;
}

/** Puts the user on the plan with this slug (an ACTIVE assignment, the way the entitlement gate reads it). */
export async function assignPlan(stack: MoneyStack, userId: string, slug: string): Promise<string> {
  const plan = await stack.prisma.plan.findUniqueOrThrow({ where: { slug } });
  await stack.prisma.userPlanAssignment.updateMany({
    where: { userId, status: 'ACTIVE' },
    data: { status: 'CANCELLED' },
  });
  await stack.prisma.userPlanAssignment.create({
    data: { userId, planId: plan.id, status: 'ACTIVE', startsAt: new Date() },
  });
  return plan.id;
}

/** Credit the user "bought": a real TOPUP ledger row on the purchased bucket. */
export async function topUp(stack: MoneyStack, userId: string, micro: bigint): Promise<void> {
  const wallet = await stack.wallets.ensure(userId);
  await stack.wallets.applyCredit({
    userId,
    walletId: wallet.id,
    amountMicroUsd: micro,
    kind: CreditLedgerKind.TOPUP,
    toGrant: false,
    sourceEventId: `mm-topup-${randomUUID()}`,
    actorUserId: null,
    reason: null,
  });
}

/** Spends the wallet down to nothing through the real ledger (an operator debit on both buckets). */
export async function emptyWallet(stack: MoneyStack, userId: string): Promise<void> {
  const balances = await available(stack, userId);
  if (balances === 0n) return;
  const wallet = await stack.wallets.ensure(userId);
  await stack.wallets.applyDebit({
    userId,
    walletId: wallet.id,
    amountMicroUsd: balances,
    kind: CreditLedgerKind.ADMIN_ADJUSTMENT,
    grantOnly: false,
    sourceEventId: null,
    actorUserId: userId,
    reason: 'matrix: spend the wallet to zero',
  });
}

/** What the wallet can pay now, with this month's plan grant applied the way the charge path applies it. */
export async function available(stack: MoneyStack, userId: string): Promise<bigint> {
  return (await stack.grants.ensureCurrentPeriod(userId)).availableMicroUsd;
}

export type LedgerView = {
  entries: number;
  /** SUM(amount) over every row: the wallet's available balance, if the ledger is honest. */
  sumMicroUsd: bigint;
  /** What the user is out of pocket for jobs: holds, settled spend and refunds netted together. */
  drawn: bigint;
  reserved: bigint;
  available: bigint;
  grantSum: bigint;
  purchasedSum: bigint;
  wallet: { grant: bigint; purchased: bigint };
};

const JOB_KINDS: ReadonlySet<CreditLedgerKind> = new Set([
  CreditLedgerKind.RESERVATION,
  CreditLedgerKind.RESERVATION_RELEASE,
  CreditLedgerKind.CONSUMPTION,
  CreditLedgerKind.PROVIDER_FAILURE_REFUND,
  CreditLedgerKind.BUDGET_REFUND,
]);

/**
 * The credit ledger of one user, read from the table. A held-then-settled dollar is RESERVATION (-P),
 * RESERVATION_RELEASE (+P) and CONSUMPTION (-P); a refund is PROVIDER_FAILURE_REFUND (+P). So `drawn`
 * (minus the sum of those four kinds) is exactly what the user is out for jobs, whatever the order.
 */
export async function ledgerOf(stack: MoneyStack, userId: string): Promise<LedgerView> {
  const rows = await stack.prisma.creditLedgerEntry.findMany({ where: { userId } });
  const wallet = await stack.prisma.userCreditWallet.findUnique({ where: { userId } });
  const sum = (pick: (row: (typeof rows)[number]) => bigint): bigint =>
    rows.reduce((total, row) => total + pick(row), 0n);
  return {
    entries: rows.length,
    sumMicroUsd: sum((row) => row.amountMicroUsd),
    drawn: -sum((row) => (JOB_KINDS.has(row.kind) ? row.amountMicroUsd : 0n)),
    reserved: wallet?.reservedMicroUsd ?? 0n,
    available:
      wallet === null
        ? 0n
        : wallet.grantMicroUsd + wallet.purchasedMicroUsd - wallet.reservedMicroUsd,
    grantSum: sum((row) => row.grantDeltaMicroUsd),
    purchasedSum: sum((row) => row.purchasedDeltaMicroUsd),
    wallet: { grant: wallet?.grantMicroUsd ?? 0n, purchased: wallet?.purchasedMicroUsd ?? 0n },
  };
}
