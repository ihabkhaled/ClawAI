import { Logger } from '@nestjs/common';

import { AppConfig } from '../../app/config/app.config';
import { httpRequest } from './http-client.utility';
import { buildInterServiceAuthHeader } from './inter-service-auth.utility';
import {
  RESEARCH_CRAWL_REQUEST_TIMEOUT_MS,
  RESEARCH_REQUEST_TIMEOUT_MS,
  RESEARCH_TOOL_FETCH_TIMEOUT_MS,
  SEARCH_FETCH_EXTRACT_DEFAULT_MAX_RESULTS,
  SEARCH_ONLY_DEFAULT_MAX_RESULTS,
  SEARCH_THEN_FETCH_DEFAULT_MAX_RESULTS,
} from '../constants/research-client.constants';
import type {
  ResearchRequest,
  ResearchRunResponse,
  ResearchToolFetchOutcome,
  ResearchToolFetchView,
} from '../../modules/chat-messages/types/research.types';
import { ResearchWorkflow } from '../enums/research-workflow.enum';

const logger = new Logger('ResearchClient');

/**
 * Call the research-service to produce an evidence bundle for a single chat
 * turn, on the INTERNAL service-token route, naming the user explicitly.
 *
 * This used to forward the user's bearer token to the user route, which is
 * gated ADMIN_SYSTEM_VIEW. Every non-admin user got a 403 that was swallowed
 * below to `null`, so research silently never ran for anyone but an admin —
 * and testing as an admin showed it working. The plan gate is applied in this
 * service before any call gets here, which is why the internal route may trust
 * the stated user id.
 */
export async function runResearch(
  baseUrl: string,
  request: ResearchRequest,
  /** The caller's Stop: aborting it closes the request, so research-service stops searching for a user who left. */
  signal?: AbortSignal,
): Promise<ResearchRunResponse | null> {
  const start = Date.now();
  try {
    const response = await httpRequest<ResearchRunResponse>({
      url: `${baseUrl}/api/v1/internal/research/runs`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: {
        userId: request.userId,
        intent: request.intent,
        workflow: request.workflow,
        searchProviderId: request.searchProviderId,
        requestedModel: request.requestedModel,
        requestedProvider: request.requestedProvider,
        maxResults: request.maxResults ?? inferDefaultMaxResults(request.workflow),
        correlationId: request.correlationId,
        maxPages: request.maxPages,
        render: request.render,
        searchQuery: request.searchQuery,
        ...(request.userMediaUrls === undefined || request.userMediaUrls.length === 0
          ? {}
          : { userMediaUrls: request.userMediaUrls }),
        ...(request.userLinkUrls === undefined || request.userLinkUrls.length === 0
          ? {}
          : { userLinkUrls: request.userLinkUrls }),
        ...researchEngineFields(request),
      },
      timeoutMs:
        request.timeoutMs ??
        (request.workflow === ResearchWorkflow.SITE_CRAWL
          ? RESEARCH_CRAWL_REQUEST_TIMEOUT_MS
          : RESEARCH_REQUEST_TIMEOUT_MS),
      ...(signal === undefined ? {} : { signal }),
    });
    if (!response.ok) {
      logger.warn(
        `runResearch: non-2xx status=${String(response.status)} for user=${request.userId}`,
      );
      return null;
    }
    const latency = Date.now() - start;
    logger.log(`runResearch: completed in ${String(latency)}ms runId=${response.data.id}`);
    return response.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.warn(`runResearch: failed for user=${request.userId}: ${message}`);
    return null;
  }
}

/**
 * One page for the `web_fetch` tool, read by research-service on the internal
 * service-token route so the same chain applies as to every other fetch: domain
 * policy, robots.txt, the escalation tiers and the SSRF checks (ADR-121). The
 * plan gate is the caller's; a refusal comes back as `ok: false` and is never
 * retried another way (rule 50).
 */
export async function fetchPageViaResearch(
  baseUrl: string,
  request: { userId: string; url: string; timeoutMs?: number; signal?: AbortSignal },
): Promise<ResearchToolFetchOutcome> {
  try {
    const response = await httpRequest<ResearchToolFetchView & { message?: unknown }>({
      url: `${baseUrl}/api/v1/internal/research/fetch`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: { userId: request.userId, url: request.url },
      timeoutMs: request.timeoutMs ?? RESEARCH_TOOL_FETCH_TIMEOUT_MS,
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    });
    if (!response.ok) {
      const message = typeof response.data.message === 'string' ? response.data.message : '';
      return { ok: false, status: response.status, message };
    }
    return { ok: true, view: response.data };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.warn(`fetchPageViaResearch: failed for user=${request.userId}: ${message}`);
    return { ok: false, status: 0, message };
  }
}

/**
 * One public social, blog, forum or developer page read as text by research-service (ADR-271 addendum), on the
 * internal service-token route. Returns the raw JSON answer, or null when there is none (a non-2xx status, a timeout,
 * Stop): the caller reads and clamps it. Never throws.
 */
export async function readPlatformContent(
  request: { userId: string; url: string; timeoutMs: number; serviceTimeoutMs: number },
  signal?: AbortSignal,
): Promise<unknown> {
  try {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().RESEARCH_SERVICE_URL}/api/v1/internal/platform-content/read`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: { url: request.url, userId: request.userId, timeoutMs: request.serviceTimeoutMs },
      timeoutMs: request.timeoutMs,
      ...(signal === undefined ? {} : { signal }),
    });
    if (!response.ok) {
      logger.warn(`readPlatformContent: non-2xx status=${String(response.status)}`);
      return null;
    }
    return response.data;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.warn(`readPlatformContent: failed: ${message}`);
    return null;
  }
}

/**
 * The research engine's optional fields (B1/B2), each on the wire only when set, so an older research-service and
 * every caller that sets none send exactly the old body. Bounds are applied where the request is built
 * (`buildResearchEngineFields`), not here.
 */
function researchEngineFields(request: ResearchRequest): Partial<ResearchRequest> {
  return {
    ...(request.threadId === undefined ? {} : { threadId: request.threadId }),
    ...(request.queries === undefined || request.queries.length === 0
      ? {}
      : { queries: request.queries }),
    ...(request.languages === undefined || request.languages.length === 0
      ? {}
      : { languages: request.languages }),
    ...(request.platforms === undefined || request.platforms.length === 0
      ? {}
      : { platforms: request.platforms }),
    ...(request.depth === undefined ? {} : { depth: request.depth }),
    ...(request.round === undefined ? {} : { round: request.round }),
    ...(request.excludeUrls === undefined || request.excludeUrls.length === 0
      ? {}
      : { excludeUrls: request.excludeUrls }),
  };
}

function inferDefaultMaxResults(workflow: ResearchWorkflow): number {
  switch (workflow) {
    case ResearchWorkflow.SEARCH_ONLY:
      return SEARCH_ONLY_DEFAULT_MAX_RESULTS;
    case ResearchWorkflow.SEARCH_THEN_FETCH:
      return SEARCH_THEN_FETCH_DEFAULT_MAX_RESULTS;
    case ResearchWorkflow.SEARCH_FETCH_EXTRACT:
      return SEARCH_FETCH_EXTRACT_DEFAULT_MAX_RESULTS;
    case ResearchWorkflow.SITE_CRAWL:
      // SITE_CRAWL has no search step, so this value is never read by
      // research-service for it; a value is still returned because the
      // request body always carries one.
      return SEARCH_ONLY_DEFAULT_MAX_RESULTS;
    default:
      return SEARCH_ONLY_DEFAULT_MAX_RESULTS;
  }
}
