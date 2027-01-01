import { createRequire } from 'node:module';

import {
  type CanActivate,
  type ExecutionContext,
  Global,
  type INestApplication,
  Injectable,
  Module,
  type Provider,
} from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import { APP_GUARD } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { FeatureAccessState, type HighlightPolicyConfig, Permission } from '@claw/shared-types';
import type { Request } from 'express';
import type { Mock } from 'vitest';

import { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { LIVE_REDIS_CLIENT } from '../../../../../infrastructure/redis/constants/redis.constants';
import { HighlightAdminModule } from '../../../admin/highlight-admin.module';
import {
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_ESTIMATE_PORT,
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_PUBLICATION_PORT,
  HIGHLIGHT_SOURCE_PROBE_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
  HIGHLIGHT_START_GATE_PORT,
  HIGHLIGHT_TIKTOK_PORT,
  HIGHLIGHT_TOKEN_METER_PORT,
  HIGHLIGHT_UPLOAD_PORT,
} from '../../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../../contracts/ports/highlight-policy.port';
import { HighlightPolicyModule } from '../../../policy/highlight-policy.module';
import { HighlightRetentionModule } from '../../../retention/highlight-retention.module';
import { HighlightJobsModule } from '../../highlight-jobs.module';
import { FakeHighlightPorts } from './highlight-fake-ports.fixture';
import { FakeHighlightPrisma } from './highlight-fake-prisma.fixture';
import type { FakeRow } from './highlight-fake-table.fixture';

const require = createRequire(import.meta.url);

/** The seeded policy, switched on the way an administrator would. */
export function seededPolicy(
  overrides: Partial<HighlightPolicyConfig> = {},
): HighlightPolicyConfig {
  const seeder = require('../../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
    DEFAULT_POLICY_CONFIG: HighlightPolicyConfig;
  };
  return { ...structuredClone(seeder.DEFAULT_POLICY_CONFIG), featureEnabled: true, ...overrides };
}

export const ALICE = 'user-alice';
export const BOB = 'user-bob';
export const ADMIN = 'user-admin';
export const NOBODY = 'user-without-permission';

export type FakeCallOptions = {
  user?: string;
  body?: unknown;
  headers?: Record<string, string>;
};

export type FakeCallResult = {
  status: number;
  body: FakeRow;
  text: string;
};

/** Stands in for the AuthGuard: the `x-test-user` header names the signed-in account. */
@Injectable()
class HeaderUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & { user?: unknown }>();
    const id = request.header('x-test-user');
    if (id !== undefined) request.user = { id, role: id === ADMIN ? 'ADMIN' : 'USER' };
    return true;
  }
}

/**
 * The four real control modules in a real Nest application, reached over HTTP. Only what lives
 * outside them is faked: the database (which applies the real `where` clauses), Redis, RabbitMQ,
 * entitlements and the other packages' ports.
 */
export class HighlightWorld {
  readonly prisma = new FakeHighlightPrisma();
  readonly ports = new FakeHighlightPorts();
  readonly plans = new Map<string, string | null>([
    [ALICE, 'pro'],
    [BOB, 'pro'],
    [ADMIN, 'admin'],
    [NOBODY, 'pro'],
  ]);
  /** What each user's plan says about Highlights; a user not listed is ENABLED. */
  readonly planStates = new Map<string, FeatureAccessState>();
  readonly withoutPermission = new Set<string>([NOBODY]);
  /** The token windows auth reports per user; a user not listed answers none (ADR-257). */
  readonly quotas = new Map<string, unknown>();
  /** The token meter's one call the control routes make: giving back a deleted job's holds. */
  readonly startGate = {
    assertMayStart: vi.fn<(userId: string) => Promise<void>>(() => Promise.resolve()),
  };
  readonly tokenMeter = { releaseForJob: vi.fn((): Promise<number> => Promise.resolve(0)) };
  /** The upload package: no job has an uploaded file unless a spec says so. */
  readonly uploads = {
    isUsable: vi.fn((): Promise<boolean> => Promise.resolve(true)),
    keptViewForJob: vi.fn((): Promise<unknown> => Promise.resolve(null)),
    uploadOfJob: vi.fn((): Promise<string | null> => Promise.resolve(null)),
    remove: vi.fn((): Promise<void> => Promise.resolve()),
    purgeUser: vi.fn((): Promise<void> => Promise.resolve()),
  };
  readonly entitlements: { getEntitlements: Mock<(userId: string) => Promise<unknown>> } = {
    getEntitlements: vi.fn((userId: string): Promise<unknown> => {
      const slug = this.plans.get(userId) ?? null;
      return Promise.resolve({
        isAdmin: userId === ADMIN,
        permissions: this.withoutPermission.has(userId) ? [] : [Permission.HIGHLIGHTS_USE],
        plan: slug === null ? null : { slug },
        featureAccess: { HIGHLIGHTS: this.planStates.get(userId) ?? FeatureAccessState.ENABLED },
        ...(this.quotas.has(userId) ? { quota: this.quotas.get(userId) } : {}),
      });
    }),
  };

  app!: INestApplication;
  private testing!: TestingModule;
  private base = '';

  static async start(): Promise<HighlightWorld> {
    const world = new HighlightWorld();
    await world.boot();
    return world;
  }

  forgetPolicy(): void {
    this.testing.get<HighlightPolicyPort>(HIGHLIGHT_POLICY_PORT, { strict: false }).invalidate();
  }

  /** Replaces the active policy and drops the cache, as an admin publish does. */
  usePolicy(overrides: Partial<HighlightPolicyConfig>): void {
    const [row] = this.prisma.highlightPolicyVersion.rows;
    if (row) Reflect.set(row, 'config', seededPolicy(overrides));
    this.forgetPolicy();
  }

  async call(method: string, path: string, options: FakeCallOptions = {}): Promise<FakeCallResult> {
    const url = `${this.base}${path}`;
    assertSafeRequestUrl(url, declaredHost(this.base));
    const response = await fetch(url, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(options.user === undefined ? {} : { 'x-test-user': options.user }),
        ...options.headers,
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: (text === '' ? {} : JSON.parse(text)) as FakeRow,
      text,
    };
  }

  private providers(): { provide: string | symbol | typeof RabbitMQService; useValue: unknown }[] {
    return [
      {
        provide: LIVE_REDIS_CLIENT,
        // `get` answers the day's probe count.
        useValue: { set: vi.fn(), eval: vi.fn(), get: vi.fn().mockResolvedValue('4') },
      },
      { provide: RabbitMQService, useValue: { publishConfirmed: vi.fn(), publish: vi.fn() } },
      { provide: ENTITLEMENTS_ADAPTER, useValue: this.entitlements },
      { provide: HIGHLIGHT_SOURCE_PROBE_PORT, useValue: this.ports.probe },
      { provide: HIGHLIGHT_MODEL_GATEWAY_PORT, useValue: this.ports.models },
      { provide: HIGHLIGHT_ESTIMATE_PORT, useValue: this.ports.estimates },
      { provide: HIGHLIGHT_PUBLICATION_PORT, useValue: this.ports.publications },
      { provide: HIGHLIGHT_TIKTOK_PORT, useValue: this.ports.tiktok },
      { provide: HIGHLIGHT_CLIP_STORE_PORT, useValue: this.ports.store },
      { provide: HIGHLIGHT_MEDIA_WORKSPACE_PORT, useValue: this.ports.workspace },
      { provide: HIGHLIGHT_EVENT_PORT, useValue: this.ports.events },
      { provide: HIGHLIGHT_STAGE_REGISTRY, useValue: this.ports.registry },
      { provide: HIGHLIGHT_TOKEN_METER_PORT, useValue: this.tokenMeter },
      { provide: HIGHLIGHT_START_GATE_PORT, useValue: this.startGate },
      { provide: HIGHLIGHT_UPLOAD_PORT, useValue: this.uploads },
    ];
  }

  private async boot(): Promise<void> {
    const outside = [
      { provide: PrismaService, useValue: prismaDouble(this.prisma) },
      ...this.providers(),
    ];
    const provided: Provider[] = outside;
    const tokens = outside.map((provider) => provider.provide);

    @Global()
    @Module({ providers: provided, exports: tokens })
    class FakeOutsideModule {}

    this.testing = await Test.createTestingModule({
      imports: [
        FakeOutsideModule,
        HighlightPolicyModule,
        HighlightJobsModule,
        HighlightAdminModule,
        HighlightRetentionModule,
      ],
      providers: [{ provide: APP_GUARD, useClass: HeaderUserGuard }],
    }).compile();
    this.app = this.testing.createNestApplication({ logger: false });
    await this.app.listen(0, '127.0.0.1');
    this.base = await this.app.getUrl();
    this.prisma.highlightPolicyVersion.add({
      version: 1,
      activeKey: 'active',
      config: seededPolicy(),
      note: null,
      createdBy: null,
    });
  }
}
