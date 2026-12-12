import { PublicationRevokeOutcome } from '../../common/enums/publication-revoke-outcome.enum';

/**
 * What every route of this service is, for feature access (ADR-242). A new route MUST be added
 * here with its class, or the inventory spec fails.
 */
export enum RouteAccess {
  /** Anyone may read, signed in or not. Never depends on entitlements. */
  PUBLIC_READ = 'PUBLIC_READ',
  /** Readers taking part: comments, reactions, suggestions, reports, views. Never gated. */
  COMMUNITY = 'COMMUNITY',
  /** An owner handling what they already made. Never gated. */
  OWNER_MANAGEMENT = 'OWNER_MANAGEMENT',
  /** Creates new generated content: always passes `assertCanGenerate`. */
  GENERATION = 'GENERATION',
  /** Owner route that is gated only when this request would call a model. */
  CONDITIONAL_GENERATION = 'CONDITIONAL_GENERATION',
  /** Behind THREAD_PUBLICATIONS_MODERATE. */
  MODERATION = 'MODERATION',
  /** Health. */
  PLATFORM = 'PLATFORM',
}

export type RouteCase = {
  /** `ControllerClass.method`. */
  handler: string;
  access: RouteAccess;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  /** What the faked stores and clients answer for this request. */
  answers?: Record<string, unknown>;
  /** For CONDITIONAL_GENERATION: the variant that calls a model and so must be refused. */
  generating?: { body: unknown; answers: Record<string, unknown> };
};

const revision = {
  markdown: '# Edited\n\nA new paragraph.',
  citations: [{ evidenceId: 'e1', url: 'https://example.com/a' }],
  capMicroUsd: 1_000_000,
  idempotencyKey: 'k1',
  correlationId: 'c1',
};
const seat = (id: string): Record<string, unknown> => ({
  id,
  provider: 'GEMINI',
  model: 'gemini-2.5-flash',
  maxOutputTokens: 512,
  fallbacks: [],
});
const startBody = {
  capMicroUsd: 2_000_000,
  sourceThreadId: 'thread-1',
  idempotencyKey: 'request-1',
  correlationId: 'correlation-1',
  publicIntentVersion: 'threads-public-v1',
  contentLocale: 'en',
  topic: 'A detailed research subject about solar power costs',
  publicationType: 'article',
  authors: [seat('author-1'), seat('author-2'), seat('author-3')],
  judge: seat('judge'),
  critic: seat('critic'),
};

const boardAnswers = { 'BoardRepository.list': [], 'BoardRepository.count': 0 };
const suggestAnswers = {
  'BoardRepository.suggest': [],
  'BoardRepository.suggestCount': 10,
};
const comment = {
  id: 'cm1',
  parentId: null,
  rootId: null,
  authorId: 'owner-1',
  replyToUserId: null,
  content: 'A thoughtful comment',
  status: 'VISIBLE',
  createdAt: new Date('2026-11-30T00:00:00.000Z'),
  parent: null,
  mentions: [],
};
const commentOutcome = { summary: { likes: 1, dislikes: 0, viewerReaction: 'LIKE' } };
const reactions = { likes: 1, dislikes: 0, viewerReaction: null };
const owned = (status: string): Record<string, string> => ({
  id: 'p1',
  generationJobId: 'j1',
  status,
});
const jobState = (status: string): Record<string, unknown> => ({
  jobId: 'j1',
  status,
  stage: 'DONE',
  round: 1,
  safeErrorCode: null,
  terminal: true,
  review: null,
  draft: null,
});

const views = { views: 1, readers: 1 };

export const ROUTE_CASES: readonly RouteCase[] = [
  {
    handler: 'HealthController.check',
    access: RouteAccess.PLATFORM,
    method: 'GET',
    path: '/health',
    answers: { 'HealthService.check': { status: 'ok' } },
  },
  {
    // Prometheus scrape, reachable inside the Docker network only (nginx has no /api/v1/metrics route to this service).
    handler: 'MetricsController.scrape',
    access: RouteAccess.PLATFORM,
    method: 'GET',
    path: '/metrics',
    answers: { 'ThreadsMetricsService.render': 'claw_threads_settings_loaded_rows 3\n' },
  },
  {
    handler: 'BoardPublicController.list',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/board',
    answers: boardAnswers,
  },
  {
    handler: 'BoardPublicController.suggest',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/board/suggest?q=solar',
    answers: suggestAnswers,
  },
  {
    handler: 'PublicationDiscoveryController.list',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/discover?locale=en',
    answers: { 'PublicationsRepository.findPublicDiscoveries': [] },
  },
  {
    handler: 'PublicationDiscoveryController.sitemap',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/sitemap?locale=en',
    answers: {
      'PublicationsRepository.countPublicDiscoveries': 0,
      'PublicationsRepository.findPublicSitemapItems': [],
    },
  },
  {
    handler: 'PublicationPublicController.getPublication',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/a-thread',
    answers: {
      'PublicationsRepository.findPublic': {
        ownerId: 'owner-1',
        publicationId: 'p1',
        revision: 1,
        title: 'A Thread',
        contentLocale: 'en',
        content: { markdown: '# A Thread' },
      },
      'PublicationTranslationsRepository.listReadyLocales': [],
      'AuthorIdentityService.resolveOne': null,
    },
  },
  {
    handler: 'PublicationCommunityController.listComments',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/a-thread/comments',
    answers: {
      'PublicationCommentsRepository.findPage': {
        roots: [],
        tallies: new Map(),
        replyCounts: new Map(),
        total: 0,
        commentTotal: 0,
      },
      'AuthorIdentityService.resolveMany': new Map(),
    },
  },
  {
    handler: 'PublicationCommunityController.locateComment',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/a-thread/comments/by-id/cm1',
    answers: {
      'PublicationCommentsRepository.findCommentLocation': { id: 'cm1', rootId: 'cm1' },
    },
  },
  {
    handler: 'PublicationCommunityController.listReplies',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/a-thread/comments/cm1/replies',
    answers: {
      'PublicationCommentsRepository.findReplies': {
        rows: [],
        tallies: new Map(),
        hasMore: false,
      },
      'AuthorIdentityService.resolveMany': new Map(),
    },
  },
  {
    handler: 'PublicationCommunityController.getReactionSummary',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/a-thread/reactions',
    answers: { 'PublicationsRepository.findPublicReactionSummary': reactions },
  },
  {
    handler: 'PublicationCommunityController.getViewer',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/a-thread/viewer',
    answers: {
      'PublicationChangeRequestsRepository.findViewerOwnership': { isOwner: false },
    },
  },
  {
    handler: 'PublicationCommunityController.listCredits',
    access: RouteAccess.PUBLIC_READ,
    method: 'GET',
    path: '/thread-publications/public/a-thread/change-requests/credits',
    answers: {
      'PublicationChangeRequestsRepository.findPublicCreditIds': [],
      'AuthorIdentityService.resolveMany': new Map(),
    },
  },
  {
    handler: 'PublicationViewsController.recordAnonymousView',
    access: RouteAccess.COMMUNITY,
    method: 'POST',
    path: '/thread-publications/public/a-thread/view',
    answers: {
      'PublicationViewsRepository.recordView': views,
      'PublicationViewsRepository.readCounts': views,
    },
  },
  {
    handler: 'PublicationViewsController.recordReaderView',
    access: RouteAccess.COMMUNITY,
    method: 'POST',
    path: '/thread-publications/public/a-thread/reader-view',
    answers: { 'PublicationViewsRepository.recordView': views },
  },
  {
    handler: 'BoardController.list',
    access: RouteAccess.COMMUNITY,
    method: 'GET',
    path: '/thread-publications/board',
    answers: boardAnswers,
  },
  {
    handler: 'BoardController.suggest',
    access: RouteAccess.COMMUNITY,
    method: 'GET',
    path: '/thread-publications/board/suggest?q=solar',
    answers: suggestAnswers,
  },
  {
    handler: 'PublicationCommunityController.addComment',
    access: RouteAccess.COMMUNITY,
    method: 'POST',
    path: '/thread-publications/public/a-thread/comments',
    body: { content: 'A thoughtful comment' },
    answers: {
      'PublicationCommentsRepository.createComment': {
        kind: 'CREATED',
        comment,
        publication: { id: 'p1' },
        replyToAuthorId: null,
      },
      'AuthorIdentityService.resolveMany': new Map(),
    },
  },
  {
    handler: 'PublicationCommunityController.setCommentReaction',
    access: RouteAccess.COMMUNITY,
    method: 'PUT',
    path: '/thread-publications/public/a-thread/comments/cm1/reaction',
    body: { value: 'LIKE' },
    answers: { 'PublicationCommentsRepository.setCommentReaction': commentOutcome },
  },
  {
    handler: 'PublicationCommunityController.removeCommentReaction',
    access: RouteAccess.COMMUNITY,
    method: 'DELETE',
    path: '/thread-publications/public/a-thread/comments/cm1/reaction',
    answers: { 'PublicationCommentsRepository.removeCommentReaction': commentOutcome },
  },
  {
    handler: 'PublicationCommunityController.setReaction',
    access: RouteAccess.COMMUNITY,
    method: 'POST',
    path: '/thread-publications/public/a-thread/reactions',
    body: { value: 'LIKE' },
    answers: { 'PublicationsRepository.setPublicReaction': reactions },
  },
  {
    handler: 'PublicationCommunityController.removeReaction',
    access: RouteAccess.COMMUNITY,
    method: 'DELETE',
    path: '/thread-publications/public/a-thread/reactions',
    answers: { 'PublicationsRepository.removePublicReaction': reactions },
  },
  {
    handler: 'PublicationCommunityController.requestChange',
    access: RouteAccess.COMMUNITY,
    method: 'POST',
    path: '/thread-publications/public/a-thread/change-requests',
    body: { suggestion: 'Please add a source.' },
    answers: {
      'PublicationsRepository.createPublicChangeRequest': {
        kind: 'CREATED',
        request: { id: 'cr1' },
      },
    },
  },
  {
    handler: 'PublicationCommunityController.report',
    access: RouteAccess.COMMUNITY,
    method: 'POST',
    path: '/thread-publications/public/a-thread/reports',
    body: { reason: 'SPAM' },
    answers: { 'PublicationsRepository.createPublicReport': { id: 'rp1', status: 'OPEN' } },
  },
  {
    handler: 'PublicationListController.listMyChangeRequests',
    access: RouteAccess.COMMUNITY,
    method: 'GET',
    path: '/thread-publications/change-requests/mine',
    answers: { 'PublicationChangeRequestsRepository.findMine': [] },
  },
  {
    handler: 'PublicationListController.listOwned',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'GET',
    path: '/thread-publications/mine',
    answers: { 'PublicationsRepository.findOwnedPublications': [] },
  },
  {
    handler: 'PublicationListController.listOwnedPage',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'GET',
    path: '/thread-publications/mine/page',
    answers: {
      'PublicationOwnerPageRepository.findUnresolved': [],
      'PublicationOwnerPageRepository.findPageIds': { ids: [], total: 0 },
      'PublicationOwnerPageRepository.hydrate': [],
    },
  },
  {
    handler: 'PublicationOwnerController.approveAndPublish',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'POST',
    path: '/thread-publications/p1/publish',
    answers: {
      'PublicationsRepository.publishReadyRevision': {
        kind: 'PUBLISHED',
        newlyPublished: false,
        publication: { slug: 'a-thread' },
      },
    },
  },
  {
    handler: 'PublicationOwnerController.getRevisionReviewState',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'GET',
    path: '/thread-publications/p1/revisions/r1/revalidation-state',
    answers: {
      'PublicationsRepository.findOwnedRevisionReview': {
        revalidationJobId: null,
        safetyApproved: true,
        reviewStatus: 'READY',
        safetyReasons: [],
      },
    },
  },
  {
    handler: 'PublicationOwnerController.getGenerationState',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'GET',
    path: '/thread-publications/p1/generation-state',
    answers: {
      'PublicationsRepository.findOwnedGeneration': owned('READY_FOR_REVIEW'),
      'PublicationsRepository.hasPublishableRevision': true,
      'ThreadsGenerationClient.getPrivateState': jobState('COMPLETED'),
    },
  },
  {
    handler: 'PublicationOwnerController.getGenerationProgress',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'GET',
    path: '/thread-publications/p1/generation-progress',
    answers: {
      'PublicationsRepository.findOwnedGeneration': owned('DRAFT'),
      'ThreadsGenerationClient.getProgress': { jobId: 'j1', status: 'COMPLETED' },
    },
  },
  {
    handler: 'PublicationGenerationStreamController.openStream',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'GET',
    path: '/thread-publications/p1/generation-progress/stream',
    answers: {
      'PublicationsRepository.findOwnedGeneration': owned('DRAFT'),
      'ThreadsGenerationClient.getProgress': { jobId: 'j1', status: 'COMPLETED' },
    },
  },
  {
    handler: 'PublicationOwnerController.deletePublication',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'DELETE',
    path: '/thread-publications/p1',
    answers: {
      'PublicationsRepository.findOwnedGeneration': owned('DRAFT'),
      'ThreadsGenerationClient.getPrivateState': jobState('FAILED'),
      'PublicationsRepository.deleteOwnedUnpublished': true,
    },
  },
  {
    handler: 'PublicationOwnerController.cancelGeneration',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'POST',
    path: '/thread-publications/p1/cancel-generation',
    answers: {
      'PublicationsRepository.findOwnedGeneration': owned('DRAFT'),
      'ThreadsGenerationClient.getPrivateState': jobState('RUNNING'),
    },
  },
  {
    handler: 'PublicationOwnerController.unpublish',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'POST',
    path: '/thread-publications/p1/unpublish',
    answers: { 'PublicationsRepository.unpublishOwned': true },
  },
  {
    handler: 'PublicationOwnerController.export',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'GET',
    path: '/thread-publications/p1/export?format=json',
    answers: { 'PublicationsRepository.findOwnedExport': { markdown: '# A', citations: [] } },
  },
  {
    handler: 'PublicationOwnerController.listChangeRequests',
    access: RouteAccess.OWNER_MANAGEMENT,
    method: 'GET',
    path: '/thread-publications/p1/change-requests',
    answers: {
      'PublicationChangeRequestsRepository.findForOwner': [],
      'AuthorIdentityService.resolveMany': new Map(),
    },
  },
  {
    handler: 'PublicationOwnerController.resolveChangeRequest',
    access: RouteAccess.CONDITIONAL_GENERATION,
    method: 'POST',
    path: '/thread-publications/p1/change-requests/cr1',
    body: { status: 'REJECTED' },
    answers: {
      'PublicationsRepository.findOwnedChangeRequest': { status: 'PENDING', ownerResponse: null },
      'PublicationsRepository.resolveOwnedChangeRequest': true,
    },
    generating: {
      body: { status: 'ACCEPTED', revision },
      answers: {
        'PublicationsRepository.findOwnedChangeRequest': {
          status: 'PENDING',
          ownerResponse: null,
        },
      },
    },
  },
  {
    handler: 'PublicationOwnerController.resolveSafety',
    access: RouteAccess.CONDITIONAL_GENERATION,
    method: 'POST',
    path: '/thread-publications/p1/safety-resolution',
    body: { action: 'REDACT', idempotencyKey: 'k1', correlationId: 'c1', capMicroUsd: 1_000_000 },
    answers: {
      'PublicationSafetyRepository.findResolvableRevision': {
        id: 'r1',
        safetyApproved: false,
        judgeScore: 88,
        criticScore: 78,
        markdown: '# Appeal\n\nDonate to GB82WEST12345698765432.',
        citations: [{ evidenceId: 'e1', url: 'https://example.com/a' }],
        gapsDisclosed: false,
      },
      'PublicationSafetyRepository.findConsentHashes': new Set<string>(),
      'PublicationSafetyRepository.createResolvedRevision': { revisionId: 'r2' },
    },
    generating: {
      body: { action: 'REDACT', idempotencyKey: 'k1', correlationId: 'c1', capMicroUsd: 1_000_000 },
      answers: {
        'PublicationSafetyRepository.findResolvableRevision': {
          id: 'r1',
          safetyApproved: false,
          judgeScore: null,
          criticScore: null,
          markdown: '# Appeal\n\nDonate to GB82WEST12345698765432.',
          citations: [{ evidenceId: 'e1', url: 'https://example.com/a' }],
          gapsDisclosed: false,
        },
        'PublicationSafetyRepository.findConsentHashes': new Set<string>(),
      },
    },
  },
  {
    handler: 'PublicationOwnerController.editRevision',
    access: RouteAccess.GENERATION,
    method: 'POST',
    path: '/thread-publications/p1/revisions',
    body: revision,
  },
  {
    handler: 'PublicationOwnerController.retryGeneration',
    access: RouteAccess.GENERATION,
    method: 'POST',
    path: '/thread-publications/p1/retry-generation',
    body: { idempotencyKey: 'retry-1' },
    answers: { 'PublicationsRepository.findOwnedGeneration': owned('DRAFT') },
  },
  {
    handler: 'PublicationGenerationController.enqueue',
    access: RouteAccess.GENERATION,
    method: 'POST',
    path: '/thread-publications/generations',
    body: startBody,
  },
  {
    handler: 'PublicationFormatController.preview',
    access: RouteAccess.GENERATION,
    method: 'POST',
    path: '/thread-publications/p1/format-preview',
    body: { idempotencyKey: 'key-12345678', correlationId: 'c1' },
    answers: {
      'FormatPassRepository.findOwnedTarget': {
        revisionId: 'r1',
        generationJobId: 'j1',
        citations: [],
      },
    },
  },
  {
    handler: 'PublicationRecommendedTeamController.get',
    access: RouteAccess.GENERATION,
    method: 'GET',
    path: '/thread-publications/recommended-team',
  },
  {
    handler: 'PublicationModerationController.listReports',
    access: RouteAccess.MODERATION,
    method: 'GET',
    path: '/thread-publications-moderation/reports',
    answers: { 'PublicationsRepository.findOpenModerationReports': [] },
  },
  {
    handler: 'PublicationModerationController.resolveReport',
    access: RouteAccess.MODERATION,
    method: 'PATCH',
    path: '/thread-publications-moderation/reports/rp1',
    body: { status: 'DISMISSED' },
    answers: { 'PublicationsRepository.resolveModerationReport': true },
  },
  {
    handler: 'PublicationModerationController.revoke',
    access: RouteAccess.MODERATION,
    method: 'POST',
    path: '/thread-publications-moderation/publications/p1/revoke',
    body: {},
    answers: { 'PublicationRevokeRepository.revoke': PublicationRevokeOutcome.REVOKED },
  },
  {
    handler: 'PublicationGenerationRepairController.repairOrphans',
    access: RouteAccess.MODERATION,
    method: 'POST',
    path: '/thread-publications-moderation/orphan-generations/repair',
    body: { jobs: [{ jobId: 'j1', ownerId: 'owner-1' }] },
    answers: { 'PublicationsRepository.isJobReferenced': true },
  },
];
