import type { AddressInfo } from 'node:net';
import { APP_GUARD } from '@nestjs/core';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  JWT_ALGORITHM,
  USER_JWT_AUDIENCE,
  USER_JWT_ISSUER,
  USER_TOKEN_KIND,
} from '@claw/shared-constants';
import { Permission } from '@claw/shared-types';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthGuard } from '../../../../app/guards/auth.guard';
import { RolesGuard } from '../../../../app/guards/roles.guard';
import { configureBodyParser } from '../../../../app/utilities/body-parser.utility';
import { UserRole } from '../../../../common/enums';
import { PlanModelAccessMode } from '../../../../generated/prisma';
import { RolesService } from '../../../roles/services/roles.service';
import { ExposedModelClient } from '../../clients/exposed-model.client';
import { PlansRepository } from '../../repositories/plans.repository';
import { PlanCatalogService } from '../../services/plan-catalog.service';
import { PlanIntervalPricingService } from '../../services/plan-interval-pricing.service';
import { PlansService } from '../../services/plans.service';
import { PlansController } from '../plans.controller';

const connector = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: connector.request,
}));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
      JWT_SECRET: 'j'.repeat(32),
    }),
  },
}));

type Pair = { provider: string; model: string };
type Call = { body: { pairs: Pair[] } };

/** connector-service refuses a longer list (`validate-exposed-models.dto.ts`). */
const CONNECTOR_MAX_PAIRS = 200;

const ADMIN = `Bearer ${jwt.sign(
  {
    sub: 'admin-1',
    email: 'admin@example.com',
    role: UserRole.ADMIN,
    sessionId: 'session-1',
    tokenKind: USER_TOKEN_KIND,
  },
  'j'.repeat(32),
  { algorithm: JWT_ALGORITHM, audience: USER_JWT_AUDIENCE, issuer: USER_JWT_ISSUER },
)}`;

const planRow = {
  id: 'plan-x',
  name: 'X',
  slug: 'x',
  modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
  allowedCostClasses: [],
  modelAccess: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

/** One row exactly as the admin model-access page sends it. */
const pageRow = (index: number) => ({
  provider: 'OPENROUTER',
  model: `vendor/model-${String(index)}`,
  isAllowed: true,
  allowAsPrimary: true,
  allowAsFallback: true,
  allowAsJudge: true,
  allowInCompare: true,
  dailyTokenLimitOverride: null,
});

const pageRows = (count: number) => Array.from({ length: count }, (_, index) => pageRow(index));

const offered = (pairs: Pair[]) => ({ ok: true, status: 200, data: { valid: pairs } });

// The whole save: body parser, guards, validation, service, the connector check and the write.
describe('PUT admin/plans/:id/model-access', () => {
  const repo = { findById: vi.fn(), replaceModelAccess: vi.fn() };
  const roles = { resolvePermissionsForRequest: vi.fn() };
  let app: NestExpressApplication;
  let url = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PlansController],
      providers: [
        PlansService,
        { provide: PlansRepository, useValue: repo },
        ExposedModelClient,
        { provide: RabbitMQService, useValue: { publish: vi.fn() } },
        { provide: PlanCatalogService, useValue: {} },
        { provide: PlanIntervalPricingService, useValue: {} },
        { provide: CachedSettingsReader, useValue: {} },
        { provide: RolesService, useValue: roles },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureBodyParser(app);
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    url = `http://127.0.0.1:${String(port)}/api/v1/admin/plans/plan-x/model-access`;
    vi.spyOn(StructuredLogger.prototype, 'logAction').mockImplementation(() => {});
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    roles.resolvePermissionsForRequest.mockResolvedValue([Permission.ADMIN_PLANS_MANAGE]);
    repo.findById.mockResolvedValue(planRow);
    repo.replaceModelAccess.mockResolvedValue(planRow);
    connector.request.mockImplementation(async ({ body }: Call) =>
      body.pairs.length > CONNECTOR_MAX_PAIRS
        ? { ok: false, status: 400, data: {} }
        : offered(body.pairs),
    );
  });

  const put = (models: unknown[]): Promise<Response> =>
    fetch(url, {
      method: 'PUT',
      headers: { Authorization: ADMIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        models,
        modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
        allowedCostClasses: [],
      }),
    });

  const savedRows = (): unknown[] =>
    (repo.replaceModelAccess.mock.calls[0]?.[1] ?? []) as unknown[];

  const askedPairs = (): number[] =>
    connector.request.mock.calls.map(([call]) => (call as Call).body.pairs.length);

  it('saves a row with no daily override, which the page sends as null', async () => {
    expect((await put(pageRows(1))).status).toBe(200);
    expect(savedRows()).toHaveLength(1);
  });

  it.each([201, 501, 3_000])('saves %i models', async (count) => {
    expect((await put(pageRows(count))).status).toBe(200);
    expect(savedRows()).toHaveLength(count);
    expect(Math.max(...askedPairs())).toBeLessThanOrEqual(CONNECTOR_MAX_PAIRS);
    expect(askedPairs().reduce((total, size) => total + size, 0)).toBe(count);
  });

  it('saves the longest list the API takes, every character escaped', async () => {
    const body = Array.from({ length: 5_000 }, (_, index) => ({
      ...pageRow(index),
      // Six bytes each on the wire (rules/11 rule 8): the largest body the schema allows.
      provider: '\u0001'.repeat(64),
      model: `${'\u0001'.repeat(124)}${String(index).padStart(4, '0')}`,
      isAllowed: false,
      dailyTokenLimitOverride: 1_000_000_000,
    }));

    expect((await put(body)).status).toBe(200);
    expect(savedRows()).toHaveLength(5_000);
  });

  it('refuses a longer list and writes nothing', async () => {
    expect((await put(pageRows(5_001))).status).toBe(400);
    expect(connector.request).not.toHaveBeenCalled();
    expect(repo.replaceModelAccess).not.toHaveBeenCalled();
  });

  it('writes nothing when a model in the last batch is not offered', async () => {
    connector.request.mockImplementation(async ({ body }: Call) =>
      offered(body.pairs.filter((pair) => pair.model !== 'vendor/model-999')),
    );

    const response = await put(pageRows(1_000));

    expect(response.status).toBe(422);
    await expect(response.text()).resolves.toContain('vendor/model-999');
    expect(repo.replaceModelAccess).not.toHaveBeenCalled();
  });

  it('writes nothing when a later batch cannot be checked', async () => {
    connector.request
      .mockImplementationOnce(async ({ body }: Call) => offered(body.pairs))
      .mockRejectedValue(new Error('connector-service is down'));

    expect((await put(pageRows(1_000))).status).toBeGreaterThanOrEqual(500);
    expect(repo.replaceModelAccess).not.toHaveBeenCalled();
  });
});
