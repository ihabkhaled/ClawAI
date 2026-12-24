import { HttpException, Injectable, Logger } from '@nestjs/common';

import { AdminAuditAction, AdminAuditTarget } from '../../../common/enums/admin-audit-action.enum';
import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { CatalogHealthStatus } from '../../../common/enums/catalog-health-status.enum';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { McpFailureKind } from '../../../common/enums/mcp-failure-kind.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import {
  MAX_TOOLS_PER_MANIFEST,
  NATIVE_TOOL_NAME_MAX,
  NATIVE_TOOL_PREFIX,
  TOOL_DESCRIPTION_MAX,
} from '../../catalog/constants/catalog.constants';
import {
  type PluginManifest,
  pluginTranslationsSchema,
} from '../../catalog/schemas/plugin-manifest.schema';
import { computeManifestHash } from '../../catalog/utilities/compute-manifest-hash.utility';
import { parsePluginManifest } from '../../catalog/utilities/parse-plugin-manifest.utility';
import { McpFailure } from '../../mcp-servers/errors/mcp-failure.error';
import { mcpFailureFromEgress } from '../../mcp-servers/utilities/mcp-failure-from-egress.utility';
import { OAuthDiscoveryManager } from '../../oauth/managers/oauth-discovery.manager';
import { OAuthAppResolverManager } from '../../oauth-apps/managers/oauth-app-resolver.manager';
import { PlatformReadinessManager } from '../../platform-connections/managers/platform-readiness.manager';
import { RuntimeSettingsManager } from '../../runtime-settings/managers/runtime-settings.manager';
import { PLATFORM_SEED_BY_SLUG } from '../constants/platform-seeds';
import { UNVERIFIED_SERVER_URL } from '../constants/curated-seeds.constants';
import { CURATED_FIRST_VERSION, CURATED_PLACEHOLDER_TOOL } from '../constants/curation.constants';
import { PLATFORM_PROBE_POOL_SIZE, SIGN_IN_DETAIL } from '../constants/platform-publish.constants';
import { type CuratedAuthBody, type PublishReadyBody } from '../dto/curation.dto';
import { CuratedManifestManager } from '../managers/curated-manifest.manager';
import { CuratedProbeManager } from '../managers/curated-probe.manager';
import { CuratedCatalogRepository } from '../repositories/curated-catalog.repository';
import { type CuratedRecord, type ProbeResult } from '../types/curation.types';
import { PlatformAppMode } from '../types/platform-seed.types';
import {
  PlatformPublishOutcome,
  type PlatformPublishResult,
  type PlatformPublishRow,
} from '../types/platform-publish.types';
import { bumpPatchVersion } from '../utilities/bump-patch-version.utility';
import { summarizePublishRun, triedAt } from '../utilities/platform-publish-run.utility';
import { AdminAuditService } from './admin-audit.service';

/**
 * "Check and publish all ready platforms": one bounded admin run. A platform is ready when it needs no
 * app, or its OAuth app exists, or it supports dynamic registration. Each ready draft is probed through
 * the same guarded client as Preview tools. A server that lists tools without a credential is published
 * with exactly those tools (risk by name, never lowered by the server). One that answers but wants a
 * sign-in is published too, its tools read later with each user's own connection and kept per user.
 * One that does not answer is left a draft. At most platforms.bulkProbeMaxPerRun are probed per run.
 */
@Injectable()
export class PlatformPublishService {
  private readonly logger = new Logger(PlatformPublishService.name);

  constructor(
    private readonly repository: CuratedCatalogRepository,
    private readonly manifests: CuratedManifestManager,
    private readonly probe: CuratedProbeManager,
    private readonly readiness: PlatformReadinessManager,
    private readonly settings: RuntimeSettingsManager,
    private readonly audit: AdminAuditService,
    private readonly discovery: OAuthDiscoveryManager,
    private readonly apps: OAuthAppResolverManager,
  ) {}

  async run(adminId: string, options: PublishReadyBody): Promise<PlatformPublishResult> {
    const [records, appSlugs, max] = await Promise.all([
      this.repository.findAllCurated(false),
      this.readiness.appSlugs(),
      this.settings.loadBulkProbeMax(),
    ]);
    const rows: PlatformPublishRow[] = [];
    const ready: Array<{ record: CuratedRecord; manifest: PluginManifest }> = [];
    for (const record of records) {
      if (options.slugs !== undefined && !options.slugs.includes(record.slug)) continue;
      const manifest = this.draftManifest(record);
      if (manifest === null) continue;
      const mode = this.readiness.modeOf(record.slug, manifest);
      if (!this.readiness.isReady(mode, record.slug, manifest, appSlugs)) {
        rows.push(
          this.row(record.slug, PlatformPublishOutcome.NEEDS_ADMIN_APP, 0, 'NEEDS_ADMIN_APP'),
        );
        continue;
      }
      ready.push({ record, manifest });
    }
    // Least recently tried first (never tried leads): a platform that keeps failing goes to the back after each real
    // try, so with more failing platforms than the cap the rest still get their turn instead of the same few every run.
    ready.sort((a, b) => triedAt(a.record) - triedAt(b.record));
    const batch = ready.slice(0, max);
    for (let index = 0; index < batch.length; index += PLATFORM_PROBE_POOL_SIZE) {
      const group = batch.slice(index, index + PLATFORM_PROBE_POOL_SIZE);
      rows.push(
        ...(await Promise.all(
          group.map(async (item) => {
            const row = await this.one(adminId, item, options);
            if (!options.dryRun) await this.markTried(item.record, row);
            return row;
          }),
        )),
      );
    }
    const result = summarizePublishRun(rows, {
      dryRun: options.dryRun,
      checked: batch.length,
      ready: ready.length,
    });
    this.logger.log(
      `run: admin=${adminId} dryRun=${String(options.dryRun)} checked=${String(result.checked)} published=${String(result.published)} signInOnly=${String(result.signInOnly)} failed=${String(result.failed)} remaining=${String(result.remaining)}`,
    );
    return result;
  }

  /** Remembers that this platform was just tried (the catalogue health stamp), so the next run starts elsewhere. */
  private async markTried(record: CuratedRecord, row: PlatformPublishRow): Promise<void> {
    const worked =
      row.outcome === PlatformPublishOutcome.PUBLISHED ||
      row.outcome === PlatformPublishOutcome.PUBLISHED_SIGN_IN_ONLY;
    try {
      await this.repository.writeHealth(record.id, {
        status: worked ? CatalogHealthStatus.OK : CatalogHealthStatus.DOWN,
        latencyMs: null,
        errorCode: worked ? null : row.reason,
      });
    } catch {
      // The run's answer does not depend on it; a missed stamp only means this platform may be tried again sooner.
      this.logger.warn(`markTried: the try of ${record.slug} was not recorded`);
    }
  }

  private draftManifest(record: CuratedRecord): PluginManifest | null {
    const eligible =
      record.deletedAt === null &&
      record.status === CatalogStatus.DRAFT &&
      record.needsVerification &&
      !record.globallyEnabled &&
      record.current !== null;
    if (!eligible) return null;
    const parsed = parsePluginManifest(record.current?.manifest);
    if (!parsed.ok || parsed.manifest.runtime.kind !== RuntimeKind.MCP_REMOTE) return null;
    // A seed whose real address was never found carries a stand-in; it is never probed.
    return parsed.manifest.runtime.server.url === UNVERIFIED_SERVER_URL ? null : parsed.manifest;
  }

  private async one(
    adminId: string,
    item: { record: CuratedRecord; manifest: PluginManifest },
    options: { dryRun: boolean; includeSignInOnly: boolean },
  ): Promise<PlatformPublishRow> {
    const { record, manifest } = item;
    const runtime = manifest.runtime;
    if (runtime.kind !== RuntimeKind.MCP_REMOTE) {
      return this.row(record.slug, PlatformPublishOutcome.PROBE_FAILED, 0, 'NOT_REMOTE');
    }
    let probed: ProbeResult | null = null;
    try {
      probed = await this.probe.run({
        url: runtime.server.url,
        transport: runtime.server.transport,
        authKind: AuthKind.NONE,
        curatedReadTools: PLATFORM_SEED_BY_SLUG.get(record.slug)?.readTools ?? [],
      });
    } catch (error) {
      const failure = this.failureOf(error);
      if (failure.blocked) {
        return this.row(record.slug, PlatformPublishOutcome.BLOCKED, 0, 'BLOCKED');
      }
      // Only a server that says "sign in first" (401 or 403) counts; any other answer is a failure.
      if (!(failure.signInFirst && manifest.auth.kind !== AuthKind.NONE)) {
        return this.row(record.slug, PlatformPublishOutcome.PROBE_FAILED, 0, String(failure.kind));
      }
      if (!options.includeSignInOnly) {
        return this.row(
          record.slug,
          PlatformPublishOutcome.PROBE_FAILED,
          0,
          'SIGN_IN_ONLY_SKIPPED',
        );
      }
    }
    return this.publishIfSignInWorks(adminId, record, manifest, probed, options.dryRun);
  }

  private async publishIfSignInWorks(
    adminId: string,
    record: CuratedRecord,
    manifest: PluginManifest,
    probed: ProbeResult | null,
    dryRun: boolean,
  ): Promise<PlatformPublishRow> {
    // The tool probe proves the server answers, not that anyone can sign in: a platform whose sign-in data we refuse
    // would be live with a Connect button that always fails.
    if (!(await this.canSignIn(record.slug, manifest))) {
      return this.row(record.slug, PlatformPublishOutcome.PROBE_FAILED, 0, 'SIGN_IN_UNAVAILABLE');
    }
    return probed === null
      ? this.publish(adminId, record, manifest, null, dryRun)
      : this.publishRead(adminId, record, manifest, probed, dryRun);
  }

  private async canSignIn(slug: string, manifest: PluginManifest): Promise<boolean> {
    const { auth, runtime } = manifest;
    const discovers = auth.kind === AuthKind.OAUTH2_PKCE && auth.oauth.discovery === true;
    if (!discovers || runtime.kind !== RuntimeKind.MCP_REMOTE) return true;
    if (this.readiness.modeOf(slug, manifest) !== PlatformAppMode.ADMIN_APP) {
      return this.discovery.canSelfRegister(runtime.server.url);
    }
    // With an admin app the client exists already. When the admin also saved both sign-in addresses, those are
    // where a sign-in goes (OAuthTargetManager.addressesFor) and the server is not asked for any. Otherwise the
    // server's own addresses are needed, and discovery refuses one on another origin.
    const app = await this.apps.forSlug(slug);
    return app?.authorizeUrl && app.tokenUrl
      ? true
      : (await this.discovery.endpointsFor(runtime.server.url)) !== null;
  }

  private async publishRead(
    adminId: string,
    record: CuratedRecord,
    manifest: PluginManifest,
    probed: ProbeResult,
    dryRun: boolean,
  ): Promise<PlatformPublishRow> {
    const fits = (tool: ProbeResult['tools'][number]): boolean =>
      tool.curatable &&
      `${NATIVE_TOOL_PREFIX}_${record.slug}_${tool.name}`.length <= NATIVE_TOOL_NAME_MAX;
    // A manifest can only name plain tools. When the server also lists tools under names it cannot carry
    // (capitals, hyphens, dots, long names), publishing a partial list would drop them silently. Publish the
    // platform as "tools after sign-in" instead: each user's own list keeps every tool, by local name.
    if (probed.tools.length > 0 && !probed.tools.every(fits)) {
      return this.publish(adminId, record, manifest, null, dryRun, 'NAMES_AFTER_SIGN_IN');
    }
    const tools = probed.tools.slice(0, MAX_TOOLS_PER_MANIFEST);
    return tools.length === 0
      ? this.row(record.slug, PlatformPublishOutcome.NO_TOOLS, 0, 'NO_USABLE_TOOLS')
      : this.publish(adminId, record, manifest, tools, dryRun);
  }

  /** Writes the new version and switches the entry on; `tools` null means "lists its tools after sign-in". */
  private async publish(
    adminId: string,
    record: CuratedRecord,
    manifest: PluginManifest,
    tools: ProbeResult['tools'] | null,
    dryRun: boolean,
    note: string | null = null,
  ): Promise<PlatformPublishRow> {
    const outcome =
      tools === null
        ? PlatformPublishOutcome.PUBLISHED_SIGN_IN_ONLY
        : PlatformPublishOutcome.PUBLISHED;
    const toolCount = tools?.length ?? 0;
    if (dryRun) return this.row(record.slug, PlatformPublishOutcome.READY, toolCount, note);
    const current = record.current;
    if (current === null)
      return this.row(record.slug, PlatformPublishOutcome.PROBE_FAILED, 0, 'NO_VERSION');
    const version = bumpPatchVersion(current.version, CURATED_FIRST_VERSION);
    const next = this.rebuild(record, manifest, version, tools);
    await this.repository.update(
      record.id,
      {
        status: CatalogStatus.PUBLISHED,
        needsVerification: false,
        category: next.category,
        publisher: next.publisher,
        iconKey: next.iconKey,
        homepageUrl: next.homepageUrl ?? null,
        translations: next.translations,
        allowedPlanSlugs: record.allowedPlanSlugs,
        adminNotes: record.adminNotes,
      },
      {
        version,
        manifest: next,
        manifestHash: computeManifestHash(next),
        // The stand-in tool must never be offered or called; the user's own tool list replaces it.
        disabledTools: tools === null ? [CURATED_PLACEHOLDER_TOOL] : [],
      },
    );
    await this.repository.setEnabled(record.id, true);
    await this.audit.record(
      adminId,
      AdminAuditAction.CATALOG_UPDATED,
      AdminAuditTarget.CATALOG_ENTRY,
      record.slug,
      { bulkPublish: true, outcome, toolCount, version },
    );
    return this.row(record.slug, outcome, toolCount, note);
  }

  private rebuild(
    record: CuratedRecord,
    manifest: PluginManifest,
    version: string,
    tools: ProbeResult['tools'] | null,
  ): PluginManifest {
    const runtime = manifest.runtime;
    if (runtime.kind !== RuntimeKind.MCP_REMOTE) return manifest;
    const translations = pluginTranslationsSchema.parse(record.translations);
    return this.manifests.build({
      slug: record.slug,
      version,
      publisher: record.publisher,
      category: record.category,
      iconKey: record.iconKey,
      ...(record.homepageUrl === null ? {} : { homepageUrl: record.homepageUrl }),
      translations,
      server: runtime.server,
      auth: this.authBody(manifest),
      tools:
        tools === null
          ? manifest.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              riskLevel: RiskLevel.WRITE,
            }))
          : tools.map((tool) => ({
              name: tool.name,
              description: (tool.description === '' ? tool.name : tool.description).slice(
                0,
                TOOL_DESCRIPTION_MAX,
              ),
              riskLevel: tool.defaultRisk,
              inputSchema: tool.inputSchema,
            })),
    });
  }

  private authBody(manifest: PluginManifest): CuratedAuthBody {
    const auth = manifest.auth;
    switch (auth.kind) {
      case AuthKind.NONE:
        return { kind: AuthKind.NONE };
      case AuthKind.API_KEY:
        return { kind: AuthKind.API_KEY, headerName: auth.headerName };
      case AuthKind.BEARER_TOKEN:
        return { kind: AuthKind.BEARER_TOKEN, headerName: auth.headerName };
      case AuthKind.OAUTH2_PKCE: {
        const { authorizeUrl, tokenUrl, discovery, scopes, clientId } = auth.oauth;
        return {
          kind: AuthKind.OAUTH2_PKCE,
          oauth: {
            scopes,
            ...(authorizeUrl === undefined ? {} : { authorizeUrl }),
            ...(tokenUrl === undefined ? {} : { tokenUrl }),
            ...(discovery === true ? { discovery: true as const } : {}),
            ...(clientId === undefined ? {} : { clientId }),
          },
        };
      }
    }
  }

  /** A failure kind, or blocked for an admin rule or address-guard refusal. Never raw server text. */
  private failureOf(error: unknown): {
    kind: McpFailureKind | null;
    blocked: boolean;
    signInFirst: boolean;
  } {
    if (error instanceof HttpException) return { kind: null, blocked: true, signInFirst: false };
    const failure = error instanceof McpFailure ? error : mcpFailureFromEgress(error);
    return {
      kind: failure.kind,
      blocked: false,
      signInFirst: failure.kind === McpFailureKind.REJECTED && SIGN_IN_DETAIL.test(failure.detail),
    };
  }

  private row(
    slug: string,
    outcome: PlatformPublishOutcome,
    toolCount: number,
    reason: string | null,
  ): PlatformPublishRow {
    return { slug, outcome, toolCount, reason };
  }
}
