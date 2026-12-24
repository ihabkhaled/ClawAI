import { Injectable, Logger, NotFoundException } from '@nestjs/common';

import { InstallToolsOutcomeKind } from '../../../common/enums/install-tools-outcome-kind.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { InvokeErrorCode } from '../../../common/enums/invoke-error-code.enum';
import { PLATFORM_SEED_BY_SLUG } from '../../admin-curation/constants/platform-seeds';
import { classifyToolRisk } from '../../admin-curation/utilities/classify-tool-risk.utility';
import { extractToolHints } from '../../admin-curation/utilities/extract-tool-hints.utility';
import {
  NATIVE_TOOL_NAME_MAX,
  NATIVE_TOOL_PREFIX,
  TOOL_NAME_PATTERN,
} from '../../catalog/constants/catalog.constants';
import { type PluginManifest } from '../../catalog/schemas/plugin-manifest.schema';
import { type McpDiscovery } from '../../mcp-servers/types/mcp-client.types';
import { parsePluginManifest } from '../../catalog/utilities/parse-plugin-manifest.utility';
import { McpToolSnapshotManager } from '../../mcp-servers/managers/mcp-tool-snapshot.manager';
import { mcpFailureFromEgress } from '../../mcp-servers/utilities/mcp-failure-from-egress.utility';
import { RuntimeSettingsManager } from '../../runtime-settings/managers/runtime-settings.manager';
import {
  type InstallDiscoveryResult,
  type InstallToolsOutcome,
} from '../types/install-tools.types';
import { InstallToolsRepository } from '../repositories/install-tools.repository';
import { InvokeTargetsRepository } from '../repositories/invoke-targets.repository';
import { McpExecutorManager } from './mcp-executor.manager';

/**
 * Reads the tools a platform lists after sign-in, with THIS user's own connection, and keeps them for
 * this install only: never shared across users, never read for anyone else. Every tool is vetted like an
 * own server's (clean text, schema in the safe subset, a hash), starts as WRITE (a name that suggests
 * deleting is DESTRUCTIVE; a person-curated READ tool may be READ) and can only be raised by the server's
 * hint. A tool that is new, gone or changed loses any standing grant it had.
 */
@Injectable()
export class InstallToolsManager {
  private readonly logger = new Logger(InstallToolsManager.name);

  constructor(
    private readonly targets: InvokeTargetsRepository,
    private readonly executor: McpExecutorManager,
    private readonly snapshots: McpToolSnapshotManager,
    private readonly repository: InstallToolsRepository,
    private readonly settings: RuntimeSettingsManager,
  ) {}

  async refresh(
    userId: string,
    installId: string,
    signal?: AbortSignal,
  ): Promise<InstallToolsOutcome> {
    const install = await this.targets.findInstall(userId, installId);
    if (install === null) throw this.notFound();
    const parsed = parsePluginManifest(install.manifest);
    if (!parsed.ok || parsed.manifest.runtime.kind !== RuntimeKind.MCP_REMOTE) {
      return { kind: InstallToolsOutcomeKind.UNAVAILABLE };
    }
    const manifest = parsed.manifest;
    const discovery = await this.discover(userId, install, manifest, signal);
    if (discovery === InstallToolsOutcomeKind.NOT_SIGNED_IN)
      return { kind: InstallToolsOutcomeKind.NOT_SIGNED_IN };
    if (discovery === null) return { kind: InstallToolsOutcomeKind.UNAVAILABLE };
    const snapshot = this.snapshots.build(discovery.rawTools);
    const hints = extractToolHints(discovery.rawTools);
    const curatedRead = PLATFORM_SEED_BY_SLUG.get(install.slug)?.readTools ?? [];
    const max = await this.settings.loadUserToolsMax();
    // The user and a model see the local name; the vendor's own name (capitals, hyphens, dots, any length) is
    // kept beside it and goes on the wire. Two vendor names that fold to one local name keep the first only.
    const usable = snapshot.tools.filter(
      (tool) =>
        TOOL_NAME_PATTERN.test(tool.localName) &&
        `${NATIVE_TOOL_PREFIX}_${install.slug}_${tool.localName}`.length <= NATIVE_TOOL_NAME_MAX,
    );
    const kept = usable.slice(0, max);
    // Keyed by local name. The hash covers the vendor name too, so another tool that now answers to the
    // same local name counts as changed.
    const before = await this.repository.hashesOf(userId, installId);
    const keptNames = new Set(kept.map((tool) => tool.localName));
    const changed = kept.filter((tool) => before.get(tool.localName) !== tool.schemaHash);
    const gone = [...before.keys()].filter((name) => !keptNames.has(name));
    const revokeFor = [...changed.map((tool) => tool.localName), ...gone];
    const stored = await this.repository.replace(
      userId,
      installId,
      kept.map((tool) => ({
        name: tool.name,
        localName: tool.localName,
        title: tool.localName,
        description: tool.description,
        inputSchema: tool.inputSchema,
        schemaHash: tool.schemaHash,
        riskLevel: classifyToolRisk({
          name: tool.name,
          hints: hints.get(tool.name),
          curatedReadTools: curatedRead,
        }),
      })),
      revokeFor,
    );
    if (!stored) throw this.notFound();
    const skipped = snapshot.skipped.length + snapshot.tools.length - kept.length;
    this.logger.log(
      `refresh: install=${installId} stored=${String(kept.length)} skipped=${String(skipped)}`,
    );
    // Signed in, but nothing can be offered: say so instead of reporting a plain success.
    if (kept.length === 0) return { kind: InstallToolsOutcomeKind.NO_USABLE_TOOLS, skipped };
    return {
      kind: InstallToolsOutcomeKind.STORED,
      stored: kept.length,
      skipped,
      revoked: revokeFor.length,
    };
  }

  private async discover(
    userId: string,
    install: NonNullable<Awaited<ReturnType<InvokeTargetsRepository['findInstall']>>>,
    manifest: PluginManifest,
    signal: AbortSignal | undefined,
  ): Promise<McpDiscovery | InstallDiscoveryResult> {
    try {
      const found = await this.executor.discoverFor(
        {
          userId,
          installId: install.installId,
          manifest,
          credential:
            install.credential === null
              ? null
              : {
                  kind: install.credential.kind,
                  headerName: install.credential.headerName ?? '',
                  ciphertext: install.credential.ciphertext,
                },
        },
        signal,
      );
      if (found === null) {
        return manifest.auth.kind === AuthKind.NONE ? null : InstallToolsOutcomeKind.NOT_SIGNED_IN;
      }
      return found;
    } catch (error) {
      // The reason (it can name an address) stays in the log; the caller only learns "unavailable".
      this.logger.warn(`discover: ${install.slug} ${mcpFailureFromEgress(error).kind}`);
      return null;
    }
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      message: 'Plugin or server not found',
      errorCode: InvokeErrorCode.TARGET_NOT_FOUND,
    });
  }
}
