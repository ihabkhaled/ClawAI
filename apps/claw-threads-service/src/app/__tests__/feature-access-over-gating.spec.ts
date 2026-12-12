import 'reflect-metadata';

import type { AddressInfo } from 'node:net';
import { AuthGuard, RolesGuard } from '@claw/shared-auth';
import {
  JWT_ALGORITHM,
  USER_JWT_AUDIENCE,
  USER_JWT_ISSUER,
  USER_TOKEN_KIND,
} from '@claw/shared-constants';
import { ENTITLEMENTS_ADAPTER, PermissionGuard } from '@claw/shared-entitlements';
import { CachedSettingsReader } from '@claw/shared-settings';
import { UserRole } from '@claw/shared-types';
import type { INestApplication, Type } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import jwt from 'jsonwebtoken';

import {
  adapterReturning,
  adapterThatThrows,
  nothingAllowed,
} from '../../modules/generation-access/__tests__/access.fixture';
import { createRecorder } from '../../modules/generation-access/__tests__/call-recorder.fixture';
import { ThreadGenerationAccessService } from '../../modules/generation-access/services/thread-generation-access.service';
import { AuthorIdentityService } from '../../modules/author-identity/services/author-identity.service';
import { BoardIndexService } from '../../modules/board-index/services/board-index.service';
import { BoardController } from '../../modules/board/controllers/board.controller';
import { BoardPublicController } from '../../modules/board/controllers/board-public.controller';
import { BoardRepository } from '../../modules/board/repositories/board.repository';
import { BoardService } from '../../modules/board/services/board.service';
import { MetricsController } from '../../modules/metrics/controllers/metrics.controller';
import { ThreadsMetricsService } from '../../modules/metrics/services/threads-metrics.service';
import { createSettingsReader } from '../../modules/tunable-settings/__tests__/support/settings-reader.helper';
import { HealthController } from '../../modules/health/controllers/health.controller';
import { HealthService } from '../../modules/health/services/health.service';
import { CommentRateRepository } from '../../modules/publication-community/repositories/comment-rate.repository';
import { CommentRateLimitService } from '../../modules/publication-community/services/comment-rate-limit.service';
import { PublicationFormatController } from '../../modules/publication-format/controllers/publication-format.controller';
import { FormatPassRepository } from '../../modules/publication-format/repositories/format-pass.repository';
import { PublicationFormatService } from '../../modules/publication-format/services/publication-format.service';
import { ThreadsFormatClient } from '../../modules/publication-format/services/threads-format.client';
import { PublicationRevokeRepository } from '../../modules/publication-moderation/repositories/publication-revoke.repository';
import { PublicationRevokeService } from '../../modules/publication-moderation/services/publication-revoke.service';
import { PublicationTranslationsRepository } from '../../modules/publication-translations/repositories/publication-translations.repository';
import { PublicationCommunityController } from '../../modules/publications/controllers/publication-community.controller';
import { PublicationDiscoveryController } from '../../modules/publications/controllers/publication-discovery.controller';
import { PublicationGenerationRepairController } from '../../modules/publications/controllers/publication-generation-repair.controller';
import { PublicationGenerationStreamController } from '../../modules/publications/controllers/publication-generation-stream.controller';
import { PublicationGenerationController } from '../../modules/publications/controllers/publication-generation.controller';
import { PublicationListController } from '../../modules/publications/controllers/publication-list.controller';
import { PublicationModerationController } from '../../modules/publications/controllers/publication-moderation.controller';
import { PublicationOwnerController } from '../../modules/publications/controllers/publication-owner.controller';
import { PublicationPublicController } from '../../modules/publications/controllers/publication-public.controller';
import { PublicationRecommendedTeamController } from '../../modules/publications/controllers/publication-recommended-team.controller';
import { PublicationViewsController } from '../../modules/publications/controllers/publication-views.controller';
import { PublicationChangeRequestsRepository } from '../../modules/publications/repositories/publication-change-requests.repository';
import { PublicationCommentsRepository } from '../../modules/publications/repositories/publication-comments.repository';
import { PublicationOwnerPageRepository } from '../../modules/publications/repositories/publication-owner-page.repository';
import { PublicationSafetyRepository } from '../../modules/publications/repositories/publication-safety.repository';
import { PublicationViewsRepository } from '../../modules/publications/repositories/publication-views.repository';
import { PublicationsRepository } from '../../modules/publications/repositories/publications.repository';
import { CommunityNotificationService } from '../../modules/publications/services/community-notification.service';
import { GenerationActiveCapService } from '../../modules/publications/services/generation-active-cap.service';
import { GenerationOrphanRepairService } from '../../modules/publications/services/generation-orphan-repair.service';
import { GenerationPreflightService } from '../../modules/publications/services/generation-preflight.service';
import { GenerationProgressStreamService } from '../../modules/publications/services/generation-progress-stream.service';
import { GenerationStartGate } from '../../modules/publications/services/generation-start-gate.service';
import { HealingPoolService } from '../../modules/publications/services/healing-pool.service';
import { ModelCatalogClient } from '../../modules/publications/services/model-catalog.client';
import { ModelCostClassClient } from '../../modules/publications/services/model-cost-class.client';
import { ModelHealthService } from '../../modules/publications/services/model-health.service';
import { PublicationChangeRequestViewsService } from '../../modules/publications/services/publication-change-request-views.service';
import { PublicationCommentsService } from '../../modules/publications/services/publication-comments.service';
import { PublicationCommunityService } from '../../modules/publications/services/publication-community.service';
import { PublicationDiscoveryService } from '../../modules/publications/services/publication-discovery.service';
import { PublicationGenerationOwnerService } from '../../modules/publications/services/publication-generation-owner.service';
import { PublicationGenerationStartService } from '../../modules/publications/services/publication-generation-start.service';
import { PublicationLifecycleService } from '../../modules/publications/services/publication-lifecycle.service';
import { PublicationOwnerListService } from '../../modules/publications/services/publication-owner-list.service';
import { PublicationPublicReadService } from '../../modules/publications/services/publication-public-read.service';
import { PublicationReportModerationService } from '../../modules/publications/services/publication-report-moderation.service';
import { PublicationSafetyResolutionService } from '../../modules/publications/services/publication-safety-resolution.service';
import { PublicationViewsService } from '../../modules/publications/services/publication-views.service';
import { RecommendedTeamService } from '../../modules/publications/services/recommended-team.service';
import { ThreadNotificationService } from '../../modules/publications/services/thread-notification.service';
import { ThreadsGenerationClient } from '../../modules/publications/services/threads-generation.client';
import { ROUTE_CASES, RouteAccess, type RouteCase } from './route-access.fixture';

/** The real controllers, services and guards; only stores and upstream clients are faked. */
const controllers = [
  HealthController,
  MetricsController,
  BoardPublicController,
  BoardController,
  PublicationFormatController,
  PublicationGenerationController,
  PublicationRecommendedTeamController,
  PublicationListController,
  PublicationDiscoveryController,
  PublicationPublicController,
  PublicationCommunityController,
  PublicationViewsController,
  PublicationOwnerController,
  PublicationGenerationStreamController,
  PublicationModerationController,
  PublicationGenerationRepairController,
];
const realServices: Array<Type<unknown>> = [
  BoardService,
  PublicationFormatService,
  CommentRateLimitService,
  PublicationRevokeService,
  GenerationActiveCapService,
  GenerationOrphanRepairService,
  GenerationPreflightService,
  GenerationProgressStreamService,
  GenerationStartGate,
  PublicationChangeRequestViewsService,
  PublicationCommentsService,
  PublicationCommunityService,
  PublicationDiscoveryService,
  PublicationGenerationOwnerService,
  PublicationGenerationStartService,
  PublicationLifecycleService,
  PublicationOwnerListService,
  PublicationPublicReadService,
  PublicationReportModerationService,
  PublicationSafetyResolutionService,
  PublicationViewsService,
  RecommendedTeamService,
  ThreadGenerationAccessService,
];
const fakedProviders: Array<Type<unknown>> = [
  HealthService,
  ThreadsMetricsService,
  AuthorIdentityService,
  BoardIndexService,
  BoardRepository,
  CommentRateRepository,
  FormatPassRepository,
  ThreadsFormatClient,
  PublicationRevokeRepository,
  PublicationTranslationsRepository,
  PublicationChangeRequestsRepository,
  PublicationCommentsRepository,
  PublicationOwnerPageRepository,
  PublicationSafetyRepository,
  PublicationViewsRepository,
  PublicationsRepository,
  CommunityNotificationService,
  HealingPoolService,
  ModelCatalogClient,
  ModelCostClassClient,
  ModelHealthService,
  ThreadNotificationService,
  ThreadsGenerationClient,
];

/** Store and client calls that change something or start a model. */
const WRITE_CALL =
  /\.(?:add|apply|attach|cancel|complete|create|delete|discard|enqueue|mark|preview|publish|record|remove|reserve|resolve(?!Many|One|ByUsername)|retry|revoke|save|set|sync|unpublish)/u;

const secret = 'threads-over-gating-test-secret-0123456789';
const tokenFor = (role: UserRole): string =>
  jwt.sign(
    {
      sub: 'owner-1',
      email: 'reader@example.test',
      role,
      tokenKind: USER_TOKEN_KIND,
      sessionId: 'session-1',
    },
    secret,
    {
      algorithm: JWT_ALGORITHM,
      audience: USER_JWT_AUDIENCE,
      issuer: USER_JWT_ISSUER,
      expiresIn: 600,
    },
  );

const worlds = [
  {
    name: 'auth-service unreachable',
    adapter: () => adapterThatThrows(),
    status: 503,
    code: 'FEATURE_ACCESS_UNAVAILABLE',
  },
  {
    name: 'a user with zero permissions and every feature hidden',
    adapter: () => adapterReturning(nothingAllowed()),
    status: 403,
    code: 'FEATURE_NOT_PERMITTED',
  },
];

const casesOf = (...classes: RouteAccess[]): Array<[string, RouteCase]> =>
  ROUTE_CASES.filter((route) => classes.includes(route.access)).map((route) => [
    route.handler,
    route,
  ]);

describe.each(worlds)('threads routes with $name', (world) => {
  const recorder = createRecorder();
  const adapter = world.adapter();
  let app: INestApplication;
  let origin = '';

  beforeAll(async () => {
    process.env['JWT_SECRET'] = secret;
    process.env['THREADS_DATABASE_URL'] ??= 'postgresql://u:p@localhost:5432/threads';
    process.env['INTER_SERVICE_AUTH_TOKEN'] ??= secret;
    process.env['RABBITMQ_URL'] ??= 'amqp://localhost:5672';
    process.env['AUTH_SERVICE_URL'] ??= 'http://auth-service:4001';
    process.env['THREAD_GENERATION_SERVICE_URL'] ??= 'http://thread-generation-service:4020';
    const module = await Test.createTestingModule({
      controllers,
      providers: [
        ...realServices,
        ...fakedProviders.map((provide) => ({ provide, useValue: recorder.fake(provide.name) })),
        { provide: CachedSettingsReader, useValue: createSettingsReader() },
        { provide: ENTITLEMENTS_ADAPTER, useValue: adapter },
        PermissionGuard,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useExisting: PermissionGuard },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    origin = `http://127.0.0.1:${String((app.getHttpServer().address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    recorder.calls.length = 0;
    recorder.replies.clear();
    adapter.getEntitlements.mockClear();
  });

  async function send(
    route: RouteCase,
    token: string | null,
    body: unknown = route.body,
    answers: Record<string, unknown> = route.answers ?? {},
  ): Promise<{ status: number; text: string }> {
    for (const [key, value] of Object.entries(answers)) recorder.replies.set(key, value);
    const response = await fetch(`${origin}${route.path}`, {
      method: route.method,
      headers: {
        'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0',
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, text: await response.text() };
  }

  const expectWorks = (answer: { status: number; text: string }): void => {
    expect([200, 201], answer.text).toContain(answer.status);
    expect(adapter.getEntitlements).not.toHaveBeenCalled();
  };

  it.each(casesOf(RouteAccess.PUBLIC_READ, RouteAccess.PLATFORM))(
    'public %s works signed out and signed in, without reading entitlements',
    async (_handler, route) => {
      expectWorks(await send(route, null));
      expectWorks(await send(route, tokenFor(UserRole.USER)));
    },
  );

  it.each(casesOf(RouteAccess.COMMUNITY))(
    'community %s works for a signed-in reader, without reading entitlements',
    async (_handler, route) => {
      expectWorks(await send(route, tokenFor(UserRole.USER)));
    },
  );

  it('still records an anonymous view and still asks a signed-out commenter to sign in', async () => {
    const view = ROUTE_CASES.find(({ handler }) => handler.endsWith('recordAnonymousView'));
    const write = ROUTE_CASES.find(({ handler }) => handler.endsWith('.addComment'));

    expectWorks(await send(view as RouteCase, null));
    expect((await send(write as RouteCase, null)).status).toBe(401);
  });

  it.each(casesOf(RouteAccess.OWNER_MANAGEMENT))(
    'owner management %s works, without reading entitlements',
    async (_handler, route) => {
      expectWorks(await send(route, tokenFor(UserRole.USER)));
    },
  );

  it.each(casesOf(RouteAccess.CONDITIONAL_GENERATION))(
    '%s works when no model would run',
    async (_handler, route) => {
      expectWorks(await send(route, tokenFor(UserRole.USER)));
    },
  );

  it.each(casesOf(RouteAccess.MODERATION))(
    'moderation %s works for an administrator, without reading entitlements',
    async (_handler, route) => {
      expectWorks(await send(route, tokenFor(UserRole.ADMIN)));
    },
  );

  it.each(casesOf(RouteAccess.GENERATION))(
    'generation %s is refused with its own code and writes nothing',
    async (_handler, route) => {
      const answer = await send(route, tokenFor(UserRole.USER));

      expect(answer.status, answer.text).toBe(world.status);
      expect(JSON.parse(answer.text)).toMatchObject({ code: world.code });
      expect(recorder.calls.filter((call) => WRITE_CALL.test(call))).toEqual([]);
    },
  );

  it.each(casesOf(RouteAccess.CONDITIONAL_GENERATION))(
    '%s is refused with its own code and writes nothing when a model would run',
    async (_handler, route) => {
      const answer = await send(
        route,
        tokenFor(UserRole.USER),
        route.generating?.body,
        route.generating?.answers,
      );

      expect(answer.status, answer.text).toBe(world.status);
      expect(JSON.parse(answer.text)).toMatchObject({ code: world.code });
      expect(recorder.calls.filter((call) => WRITE_CALL.test(call))).toEqual([]);
    },
  );
});
