import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import type { FeatureSettlementOutcome } from '@claw/shared-entitlements';

import { AppConfig } from '../../../app/config/app.config';
import { FETCH_CACHE_TTL_MS } from '../../../common/constants/fetch.constants';
import { USER_LINK_HOST_BUSY_SENTENCE } from '../../../common/constants/user-link-read.constants';
import { HostReadLimiterService } from '../../../common/services/host-read-limiter.service';
import { BlockSignalKind } from '../../../common/enums/block-signal-kind.enum';
import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { sha256Hex } from '../../../common/utilities/crypto.utility';
import { describeFetchFailure } from '../../../common/utilities/describe-fetch-failure.utility';
import { withSafeErrorMessage } from '../../../common/utilities/stored-failure-text.utility';
import { withoutNul } from '../../../common/utilities/without-nul.utility';
import { ResearchUsageService } from '../../../common/services/research-usage.service';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { ResearchFetchOutcome } from '../../metrics/enums/research-metric-outcome.enum';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { MACHINE_READABLE_STRATEGIES } from '../constants/fetch-strategy.constants';
import { DomainPolicyOutcome } from '../enums/domain-policy-outcome.enum';
import { FetchPurpose } from '../enums/fetch-purpose.enum';
import { RobotsOutcome } from '../enums/robots-outcome.enum';
import { FetchEscalationError } from '../errors/fetch-escalation.error';
import { FetchJobRepository } from '../repositories/fetch-job.repository';
import { PageCacheRepository } from '../repositories/page-cache.repository';
import { evaluateDomainPolicy } from '../utilities/domain-policy.utility';
import { loggablePath } from '../utilities/escalation-helpers.utility';
import { pagePictureUrl } from '../utilities/page-picture.utility';
import { FetchStrategyOrchestratorService } from './fetch-strategy-orchestrator.service';
import { RobotsPolicyService } from './robots-policy.service';
import { type FetchJob, FetchJobStatus, FetchStrategyKind } from '../../../generated/prisma';
import type { EscalationOptions } from '../types/fetch-strategy.types';
import type { FetchPageExtra, FetchResult, ToolFetchView } from '../types/fetch.types';
import type { PagePicture } from '../types/page-picture.types';
import type { RobotsDecision } from '../types/robots-policy.types';
import type { FetchRequestDto } from '../dto/fetch-request.dto';

/**
 * The one fetch entry point of research-service (rule 41 §12 — no second
 * fetch path). Order, every time:
 *
 * 1. normalize the URL and apply the operator domain allow/blocklist;
 * 2. robots.txt (`RobotsPolicyService`): a Disallow refuses the fetch here,
 *    before a job row, a usage record or any strategy exists. Not for
 *    `FetchPurpose.USER_LINK`, which takes a per-site speed limit instead;
 * 3. the page cache (unless `refresh`);
 * 4. one `WEB_FETCH` unit held from the plan's allowance (refused = nothing
 *    is fetched), consumed only when the page was delivered and stored;
 * 5. the escalation chain (`FetchStrategyOrchestratorService`, ADR-121).
 */
@Injectable()
export class FetchService {
  private readonly logger = new Logger(FetchService.name);

  constructor(
    private readonly orchestrator: FetchStrategyOrchestratorService,
    private readonly robots: RobotsPolicyService,
    private readonly jobs: FetchJobRepository,
    private readonly cache: PageCacheRepository,
    private readonly researchUsage: ResearchUsageService,
    @Optional() private readonly spend?: ResearchSpendService,
    @Optional() private readonly metrics?: ResearchMetricsService,
    @Optional() private readonly hostLimiter?: HostReadLimiterService,
  ) {}

  async fetchPage(
    userId: string,
    dto: FetchRequestDto,
    purpose: FetchPurpose = FetchPurpose.PAGE,
    extra: FetchPageExtra = {},
  ): Promise<FetchResult> {
    const normalized = this.normalizeUrl(dto.url);
    this.enforceDomainPolicy(normalized);
    // robots.txt and the cache row are independent lookups, so they run side
    // by side (ADR-211). Robots is still enforced BEFORE anything is served or
    // a job row is written: a Disallow is a refusal even for a cached page.
    const cacheKey = sha256Hex(normalized);
    const [robots, cached] = await Promise.all([
      this.robots.evaluate(normalized),
      dto.refresh === true ? Promise.resolve(null) : this.cache.findByKey(cacheKey),
    ]);
    // One link the user asked for is read whatever robots.txt says; everything else obeys it.
    const isUserLink = purpose === FetchPurpose.USER_LINK;
    if (!isUserLink) {
      this.enforceRobots(normalized, robots);
    } else if (cached === null || cached.expiresAt <= new Date()) {
      await this.enforceHostSpeed(normalized);
    }

    const job = await this.jobs.create({
      userId,
      url: normalized,
      status: FetchJobStatus.RUNNING,
    });

    if (cached !== null && cached.expiresAt > new Date()) {
      await this.completeFromCache(job.id, cached);
      this.countFetch(ResearchFetchOutcome.CACHED);
      return this.cacheToResult(normalized, cached);
    }

    const reservationId = await this.holdFetch(userId, job.id);
    let outcome: FeatureSettlementOutcome = 'RELEASE';
    try {
      const { result } = await this.orchestrator.fetchWithEscalation(
        { url: normalized, timeoutMs: dto.timeoutMs },
        { ...this.escalationOptions(purpose, robots, extra.excludeKinds), renderHint: dto.render },
      );
      // A redirect to another host is that host's page: its robots.txt applies before anything is stored or served.
      await this.enforceRobotsAfterRedirect(normalized, result.finalUrl, purpose);
      await this.persist(job.id, result, cacheKey);
      outcome = 'CONSUME';
      this.countFetch(ResearchFetchOutcome.SERVED, result);
      return result;
    } catch (error) {
      throw await this.failedFetch(job.id, normalized, error);
    } finally {
      await this.settleFetch(userId, reservationId, outcome);
    }
  }

  /** The plan's hold is settled, and a delivered page goes to the cost ledger. */
  private async settleFetch(
    userId: string,
    reservationId: string | null,
    outcome: FeatureSettlementOutcome,
  ): Promise<void> {
    await this.researchUsage.settle(reservationId, outcome);
    this.spend?.record(userId, ResearchSpendKind.FETCH, outcome === 'CONSUME' ? 1 : 0);
  }

  private countFetch(outcome: ResearchFetchOutcome, served?: FetchResult): void {
    this.metrics?.recordFetch(outcome, served?.servedBy ?? null, served?.latencyMs ?? 0);
  }

  /** One `WEB_FETCH` unit held before anything is fetched. A refused job ends FAILED. */
  private async holdFetch(userId: string, jobId: string): Promise<string | null> {
    try {
      return await this.researchUsage.reserve(userId, 'WEB_FETCH', jobId);
    } catch (error) {
      await this.jobs.update(jobId, {
        status: FetchJobStatus.FAILED,
        errorMessage: describeFetchFailure(error),
        completedAt: new Date(),
      });
      throw error;
    }
  }

  /** Marks the job FAILED and builds the exception `fetchPage` rethrows. */
  private async failJob(
    jobId: string,
    normalized: string,
    error: unknown,
  ): Promise<BusinessException> {
    const raw = error instanceof Error ? error.message : 'Unknown error';
    this.logger.warn(`Fetch failed ${loggablePath(normalized)}: ${raw}`);
    // Stored and returned: a fixed sentence, never the driver or network text above.
    const message = describeFetchFailure(error);
    await this.jobs.update(jobId, {
      status: FetchJobStatus.FAILED,
      errorMessage: message,
      completedAt: new Date(),
    });
    return new BusinessException(
      'research.fetch.failed',
      ResearchErrorCode.FETCH_FAILED,
      HttpStatus.BAD_GATEWAY,
      {
        url: normalized,
        message,
        signals: error instanceof FetchEscalationError ? error.signals : [],
        strategiesTried:
          error instanceof FetchEscalationError
            ? error.attempts.map((attempt) => attempt.kind)
            : [],
      },
    );
  }

  /** `fetchPage`, reduced to what a tool-calling model may see (no raw HTML). */
  /**
   * May page text a search provider already handed us stand in for opening this URL? Only when the URL is one this
   * service would open: the domain policy allows it and its robots.txt does not Disallow it. Nothing is fetched or
   * billed for the page itself; a false answer means the caller opens the page the normal way (which refuses it).
   */
  async mayUseProviderText(url: string): Promise<boolean> {
    try {
      const normalized = this.normalizeUrl(url);
      this.enforceDomainPolicy(normalized);
      const robots = await this.robots.evaluate(normalized);
      // UNREACHABLE is a complete Disallow of the origin (RFC 9309), so it is not enough either.
      return robots.outcome === RobotsOutcome.ALLOWED;
    } catch {
      return false;
    }
  }

  async fetchPageForTool(userId: string, dto: FetchRequestDto): Promise<ToolFetchView> {
    const result = await this.fetchPage(userId, dto);
    return {
      url: result.finalUrl,
      title: result.title,
      content: result.content,
      links: result.links,
      servedBy: result.servedBy ?? null,
      archivedAt: result.archivedAt ?? null,
      extraction: result.extraction ?? null,
      thinContent: result.thinContent === true,
    };
  }

  /** The picture each page names for itself, from the page cache only. The operator's domain list applies to both. */
  async findPagePictures(urls: readonly string[]): Promise<PagePicture[]> {
    const pages = [...new Set(urls)].flatMap((url) =>
      URL.canParse(url) ? [{ url, key: sha256Hex(this.normalizeUrl(url)) }] : [],
    );
    const found = await this.cache.findPictures(
      pages.map(({ key }) => key),
      pages.map(({ url }) => url),
    );
    return pages.flatMap(({ url, key }) => {
      const page =
        found.find((row) => row.key === key) ?? found.find((row) => row.finalUrl === url);
      const pictureUrl = page?.pictureUrl;
      return pictureUrl !== undefined &&
        this.isDomainAllowed(url) &&
        this.isDomainAllowed(pictureUrl)
        ? [{ url, pictureUrl }]
        : [];
    });
  }

  private isDomainAllowed(url: string): boolean {
    try {
      this.enforceDomainPolicy(url);
      return true;
    } catch {
      return false;
    }
  }

  async getJob(id: string, userId: string): Promise<FetchJob> {
    const job = await this.jobs.findById(id, userId);
    if (job === null) {
      throw new EntityNotFoundException('FetchJob', id);
    }
    return withSafeErrorMessage(job);
  }

  async listJobs(userId: string, limit: number): Promise<Omit<FetchJob, 'content'>[]> {
    const jobs = await this.jobs.listByUser(userId, limit);
    return jobs.map((job) => withSafeErrorMessage(job));
  }

  /**
   * A robots.txt Disallow is a refusal: 403, nothing fetched, nothing billed.
   * Logged with the robots URL so an operator can see which rule applied.
   */
  private enforceRobots(url: string, robots: RobotsDecision): void {
    if (robots.outcome !== RobotsOutcome.DISALLOWED) {
      return;
    }
    this.countFetch(ResearchFetchOutcome.REFUSED);
    this.logger.log(
      `fetch.refused reason=robots_disallow path=${loggablePath(url)} robots=${robots.robotsUrl}`,
    );
    throw new BusinessException(
      'research.fetch.robotsDisallowed',
      ResearchErrorCode.FETCH_ROBOTS_DISALLOWED,
      HttpStatus.FORBIDDEN,
      { url, robotsUrl: robots.robotsUrl },
    );
  }

  /**
   * The same robots.txt rule for the host a redirect ended on. A link a person handed us keeps its exception, and a
   * same-origin redirect was covered by the check before the fetch.
   */
  private async enforceRobotsAfterRedirect(
    requested: string,
    finalUrl: string | null | undefined,
    purpose: FetchPurpose,
  ): Promise<void> {
    if (purpose === FetchPurpose.USER_LINK || !finalUrl) {
      return;
    }
    if (new URL(finalUrl).origin === new URL(requested).origin) {
      return;
    }
    this.enforceDomainPolicy(finalUrl);
    this.enforceRobots(finalUrl, await this.robots.evaluate(finalUrl));
  }

  /** Ends the job row and gives back what `fetchPage` throws: a robots refusal stays one, anything else is a fixed failure. */
  private async failedFetch(jobId: string, normalized: string, error: unknown): Promise<unknown> {
    const refusal =
      error instanceof BusinessException &&
      error.code === ResearchErrorCode.FETCH_ROBOTS_DISALLOWED;
    this.countFetch(refusal ? ResearchFetchOutcome.REFUSED : ResearchFetchOutcome.FAILED);
    const failure = await this.failJob(jobId, normalized, error);
    return refusal ? error : failure;
  }

  /** The per-site speed limit of user links: nothing is fetched, stored or billed when full. */
  private async enforceHostSpeed(url: string): Promise<void> {
    if ((await this.hostLimiter?.takeTurn(url)) !== false) {
      return;
    }
    this.countFetch(ResearchFetchOutcome.REFUSED);
    throw new BusinessException(
      'research.fetch.hostBusy',
      ResearchErrorCode.FETCH_HOST_BUSY,
      HttpStatus.TOO_MANY_REQUESTS,
      { url, message: USER_LINK_HOST_BUSY_SENTENCE },
    );
  }

  private escalationOptions(
    purpose: FetchPurpose,
    robots: RobotsDecision,
    callerExcludes: readonly FetchStrategyKind[] = [],
  ): EscalationOptions {
    const excludeKinds: FetchStrategyKind[] = [...callerExcludes];
    // The env switch stays as the operator's hard kill for the in-process
    // browser (a resource lever — ADR-094); DB enablement cannot override it.
    if (!AppConfig.get().RESEARCH_HEADLESS_RENDER_ENABLED) {
      excludeKinds.push(FetchStrategyKind.HEADLESS_BROWSER);
    }
    if (purpose === FetchPurpose.MACHINE_READABLE) {
      excludeKinds.push(
        ...Object.values(FetchStrategyKind).filter(
          (kind) => !MACHINE_READABLE_STRATEGIES.has(kind),
        ),
      );
    }
    return {
      excludeKinds,
      minHostIntervalMs: robots.crawlDelayMs,
      initialSignals:
        robots.outcome === RobotsOutcome.UNREACHABLE && purpose !== FetchPurpose.USER_LINK
          ? [BlockSignalKind.ROBOTS_UNREACHABLE]
          : [],
    };
  }

  private normalizeUrl(raw: string): string {
    const parsed = new URL(raw);
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();
    parsed.protocol = parsed.protocol.toLowerCase();
    return parsed.href;
  }

  private enforceDomainPolicy(url: string): void {
    const config = AppConfig.get();
    const result = evaluateDomainPolicy(
      url,
      config.RESEARCH_DOMAIN_ALLOWLIST,
      config.RESEARCH_DOMAIN_BLOCKLIST,
    );
    if (result.outcome === DomainPolicyOutcome.BLOCKED) {
      throw new BusinessException(
        result.reason ?? 'Domain blocked by policy',
        ResearchErrorCode.DOMAIN_BLOCKED,
        HttpStatus.FORBIDDEN,
        { url, host: result.host },
      );
    }
    if (result.outcome === DomainPolicyOutcome.NOT_ALLOWED) {
      throw new BusinessException(
        result.reason ?? 'Domain not on allowlist',
        ResearchErrorCode.DOMAIN_NOT_ALLOWED,
        HttpStatus.FORBIDDEN,
        { url, host: result.host },
      );
    }
    if (result.outcome === DomainPolicyOutcome.INVALID_URL) {
      throw new BusinessException(
        result.reason ?? 'Invalid URL',
        ResearchErrorCode.UNSAFE_URL,
        HttpStatus.BAD_REQUEST,
        { url },
      );
    }
  }

  private async completeFromCache(
    jobId: string,
    cached: { httpStatus: number; mimeType: string | null; byteSize: number },
  ): Promise<void> {
    await this.jobs.update(jobId, {
      status: FetchJobStatus.CACHED,
      httpStatus: cached.httpStatus,
      mimeType: cached.mimeType,
      byteSize: cached.byteSize,
      cacheHit: true,
      completedAt: new Date(),
    });
  }

  private cacheToResult(
    url: string,
    cached: {
      finalUrl: string | null;
      httpStatus: number;
      mimeType: string | null;
      title: string | null;
      content: string;
      links: readonly string[];
      byteSize: number;
      fetchedAt: Date;
    },
  ): FetchResult {
    return {
      url,
      finalUrl: cached.finalUrl ?? url,
      httpStatus: cached.httpStatus,
      mimeType: cached.mimeType,
      title: cached.title,
      content: cached.content,
      links: [...cached.links],
      byteSize: cached.byteSize,
      cacheHit: true,
      latencyMs: 0,
    };
  }

  private async persist(jobId: string, result: FetchResult, cacheKey: string): Promise<void> {
    await this.cache.upsert(cacheKey, {
      key: cacheKey,
      url: result.url,
      finalUrl: result.finalUrl,
      httpStatus: result.httpStatus,
      mimeType: result.mimeType,
      title: withoutNul(result.title),
      content: withoutNul(result.content),
      links: result.links,
      pictureUrl: pagePictureUrl(result.metadata, result.finalUrl),
      byteSize: result.byteSize,
      fetchedAt: new Date(),
      expiresAt: new Date(Date.now() + FETCH_CACHE_TTL_MS),
    });
    await this.jobs.update(jobId, {
      status: FetchJobStatus.COMPLETED,
      httpStatus: result.httpStatus,
      finalUrl: result.finalUrl,
      mimeType: result.mimeType,
      byteSize: result.byteSize,
      title: withoutNul(result.title),
      content: withoutNul(result.content),
      links: result.links,
      latencyMs: result.latencyMs,
      servedBy: result.servedBy ?? null,
      archivedAt: result.archivedAt === undefined ? null : new Date(result.archivedAt),
      completedAt: new Date(),
    });
  }
}
