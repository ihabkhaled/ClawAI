import { ForbiddenException, Injectable, Logger, Optional } from '@nestjs/common';

import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { InstallStatus } from '../../../common/enums/install-status.enum';
import { NATIVE_TOOL_PREFIX } from '../../catalog/constants/catalog.constants';
import { type PluginManifest } from '../../catalog/schemas/plugin-manifest.schema';
import { type OfferableTool } from '../../platform-connections/types/platform-connections.types';
import { offerableTools } from '../../platform-connections/utilities/offerable-tools.utility';
import { parsePluginManifest } from '../../catalog/utilities/parse-plugin-manifest.utility';
import { OwnServerOffersManager } from '../../own-servers-chat/managers/own-server-offers.manager';
import { RuntimeSettingsManager } from '../../runtime-settings/managers/runtime-settings.manager';
import {
  RESOLVE_LISTING_MEMORY_MAX,
  RESOLVE_LISTING_RETRY_MS,
  RESOLVE_LISTING_TIMEOUT_MS,
  RESOLVE_NOTICE_NO_TOOLS,
  RESOLVE_SYSTEM_BLOCK_DESCRIPTION_MAX,
} from '../constants/internal-plugin.constants';
import { type InternalResolveBody } from '../dto/internal-plugin.dto';
import { InstallToolsManager } from '../managers/install-tools.manager';
import { RuntimePlanGateManager } from '../managers/runtime-plan-gate.manager';
import { InvokeTargetsRepository } from '../repositories/invoke-targets.repository';
import {
  type ResolvedOffer,
  type ResolvedTool,
  type ResolveMention,
  type ResolveNotice,
  type ResolveResponse,
} from '../types/resolve.types';
import { CURATED_PLACEHOLDER_TOOL } from '../../admin-curation/constants/curation.constants';
import { type InstallTargetRecord } from '../types/target-record.types';

/**
 * POST /internal/plugins/resolve. Turns the `@mention` chips of one message into the native tools
 * the model may call this turn. Only the caller's own, enabled, available installs offer tools;
 * anything else is dropped without a word about why (the same as "not yours"). A plan without
 * plugins gets no tools and a notice, never an error: the message is answered either way.
 */
@Injectable()
export class PluginResolveService {
  private readonly logger = new Logger(PluginResolveService.name);
  private readonly listingTried = new Map<string, number>();

  constructor(
    private readonly targets: InvokeTargetsRepository,
    private readonly planGate: RuntimePlanGateManager,
    private readonly settings: RuntimeSettingsManager,
    private readonly ownServers: OwnServerOffersManager,
    // Absent (a hand-built spec) -> a platform that lists its tools after sign-in offers none until they are listed.
    @Optional() private readonly installTools?: InstallToolsManager,
  ) {}

  async resolve(body: InternalResolveBody): Promise<ResolveResponse> {
    const limits = await this.settings.loadLoopLimits();
    if (!(await this.planAllows(body.userId))) {
      return { tools: [], systemBlock: '', limits, notices: [{ code: RESOLVE_NOTICE_NO_TOOLS }] };
    }
    const tools: ResolvedTool[] = [];
    const lines: string[] = [];
    const unmatched = new Set<string>();
    for (const installId of new Set(body.refs.map((ref) => ref.installId))) {
      const install = await this.targets.findInstall(body.userId, installId);
      if (install === null) {
        // Not one of the caller's installs: it may be one of the caller's own MCP servers.
        unmatched.add(installId);
        continue;
      }
      const offered = this.offer(await this.withListedTools(body.userId, install), body.refs);
      if (offered === null) continue;
      tools.push(...offered.tools);
      lines.push(offered.line);
    }
    const own = await this.ownServers.offer(
      body.userId,
      body.refs
        .filter((ref) => unmatched.has(ref.installId))
        .map((ref) => ({ serverId: ref.installId, toolName: ref.toolName })),
    );
    tools.push(...own.tools);
    lines.push(...own.lines);
    const notices: ResolveNotice[] = [
      ...(tools.length === 0 ? [{ code: RESOLVE_NOTICE_NO_TOOLS }] : []),
      ...own.notices,
    ];
    return { tools, systemBlock: lines.join('\n'), limits, notices };
  }

  private async planAllows(userId: string): Promise<boolean> {
    try {
      await this.planGate.assertAllowed(userId);
      return true;
    } catch (error: unknown) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }

  /**
   * A platform whose manifest holds only the placeholder lists its real tools after sign-in. When this install has
   * none stored yet (a sign-in that no listener saw, a key entered later), list them now, once per pause, for this
   * user's own install. A failure leaves the install as it was: the turn answers without those tools.
   */
  private async withListedTools(
    userId: string,
    install: InstallTargetRecord,
  ): Promise<InstallTargetRecord> {
    if (this.installTools === undefined || !this.needsListing(install)) return install;
    const last = this.listingTried.get(install.installId);
    if (last !== undefined && Date.now() - last < RESOLVE_LISTING_RETRY_MS) return install;
    if (this.listingTried.size >= RESOLVE_LISTING_MEMORY_MAX) {
      const oldest = this.listingTried.keys().next();
      if (oldest.done !== true) this.listingTried.delete(oldest.value);
    }
    this.listingTried.set(install.installId, Date.now());
    try {
      await this.installTools.refresh(
        userId,
        install.installId,
        AbortSignal.timeout(RESOLVE_LISTING_TIMEOUT_MS),
      );
    } catch {
      this.logger.warn(`withListedTools: listing the tools of ${install.slug} failed`);
      return install;
    }
    return (await this.targets.findInstall(userId, install.installId)) ?? install;
  }

  private needsListing(install: InstallTargetRecord): boolean {
    if (install.status !== InstallStatus.ENABLED || (install.installTools ?? []).length > 0) {
      return false;
    }
    const parsed = parsePluginManifest(install.manifest);
    return (
      parsed.ok && parsed.manifest.tools.every((tool) => tool.name === CURATED_PLACEHOLDER_TOOL)
    );
  }

  private offer(
    install: InstallTargetRecord,
    refs: readonly ResolveMention[],
  ): ResolvedOffer | null {
    const withdrawn =
      install.catalogStatus === CatalogStatus.DRAFT ||
      install.catalogStatus === CatalogStatus.HIDDEN;
    if (install.status !== InstallStatus.ENABLED || withdrawn || !install.globallyEnabled) {
      return null;
    }
    const parsed = parsePluginManifest(install.manifest);
    if (!parsed.ok) return null;
    const mine = refs.filter((ref) => ref.installId === install.installId);
    const wholePlugin = mine.some((ref) => ref.toolName === undefined);
    const picked = new Set(mine.map((ref) => ref.toolName));
    const tools = offerableTools({
      manifest: parsed.manifest,
      installTools: install.installTools,
      permissions: install.permissions,
      disabledTools: install.disabledTools,
    })
      .filter((tool) => wholePlugin || picked.has(tool.name))
      .map((tool) => this.toResolved(install, tool));
    return tools.length === 0 ? null : { tools, line: this.describe(parsed.manifest) };
  }

  private toResolved(install: InstallTargetRecord, tool: OfferableTool): ResolvedTool {
    return {
      nativeName: `${NATIVE_TOOL_PREFIX}_${install.slug}_${tool.name}`,
      installId: install.installId,
      pluginSlug: install.slug,
      toolName: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      riskLevel: tool.riskLevel,
    };
  }

  private describe(manifest: PluginManifest): string {
    return `- ${manifest.slug}: ${manifest.translations.en.summary.slice(0, RESOLVE_SYSTEM_BLOCK_DESCRIPTION_MAX)}`;
  }
}
