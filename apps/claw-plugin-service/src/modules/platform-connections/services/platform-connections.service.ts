import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { type Locale } from '@claw/shared-types';

import { ConnectionErrorCode } from '../../../common/enums/connection-error-code.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { type PluginManifest } from '../../catalog/schemas/plugin-manifest.schema';
import { parsePluginManifest } from '../../catalog/utilities/parse-plugin-manifest.utility';
import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { OAuthTokenManager } from '../../oauth/managers/oauth-token.manager';
import { type PermissionBody } from '../dto/platform-connections.dto';
import { ConnectionPresenterManager } from '../managers/connection-presenter.manager';
import { InstallToolsManager } from '../../runtime/managers/install-tools.manager';
import { RuntimeSettingsManager } from '../../runtime-settings/managers/runtime-settings.manager';
import { type InstallToolsOutcome } from '../../runtime/types/install-tools.types';
import { PlatformReadinessManager } from '../managers/platform-readiness.manager';
import { PlatformConnectionsRepository } from '../repositories/platform-connections.repository';
import {
  type ConnectableEntryRecord,
  type ConnectionToolView,
  type ConnectionView,
} from '../types/platform-connections.types';

/**
 * GET /plugins/connections, PATCH /plugins/connections/:slug/permissions, DELETE /plugins/connections/:slug.
 * The owner is always the JWT user. Another user's connection is indistinguishable from none (404).
 * Nothing here returns a credential, a token or a client secret.
 */
@Injectable()
export class PlatformConnectionsService {
  private readonly logger = new Logger(PlatformConnectionsService.name);

  constructor(
    private readonly repository: PlatformConnectionsRepository,
    private readonly readiness: PlatformReadinessManager,
    private readonly presenter: ConnectionPresenterManager,
    private readonly installTools: InstallToolsManager,
    private readonly tokens: OAuthTokenManager,
    private readonly settings: RuntimeSettingsManager,
  ) {}

  /**
   * Every connectable platform with this user's state. A platform whose app is not set up is shown to an
   * admin (so they can finish it) and left out for everyone else, unless the user is already connected to it.
   */
  async list(userId: string, isAdmin: boolean, locale: Locale): Promise<ConnectionView[]> {
    const listMax = await this.settings.loadConnectionsListMax();
    const [entries, installs, appSlugs] = await Promise.all([
      this.repository.findConnectable(listMax),
      this.repository.findOwnedInstalls(userId, listMax),
      this.readiness.appSlugs(),
    ]);
    const bySlug = new Map(installs.map((install) => [install.slug, install]));
    const rows: ConnectionView[] = [];
    for (const entry of entries) {
      const manifest = this.manifestOf(entry);
      if (manifest === null) continue;
      const mode = this.readiness.modeOf(entry.slug, manifest);
      const view = this.presenter.present({
        entry,
        manifest,
        install: bySlug.get(entry.slug) ?? null,
        mode,
        appReady: this.readiness.isReady(mode, entry.slug, manifest, appSlugs),
        locale,
      });
      if (view.needsAdminSetup && !isAdmin && !view.connected) continue;
      rows.push(view);
    }
    return rows;
  }

  async setPermission(
    userId: string,
    slug: string,
    body: PermissionBody,
  ): Promise<ConnectionToolView[]> {
    const install = await this.repository.findOwnedInstall(userId, slug);
    if (install === null) throw this.notFound();
    const listMax = await this.settings.loadConnectionsListMax();
    const entry = (await this.repository.findConnectable(listMax)).find(
      (item) => item.slug === slug,
    );
    const manifest = entry === undefined ? null : this.manifestOf(entry);
    if (entry === undefined || manifest === null) throw this.notFound();
    const view = this.presenter.present({
      entry,
      manifest,
      install,
      mode: this.readiness.modeOf(slug, manifest),
      appReady: true,
      locale: 'en' as Locale,
    });
    const toolRisk = this.riskFor(view.tools, body);
    this.assertAllowed(body, toolRisk);
    await this.repository.savePermission({
      userId,
      installId: install.installId,
      toolName: body.toolName ?? null,
      risk: body.risk ?? null,
      permission: body.permission,
      toolRisk,
      confirmedDestructive: false,
    });
    this.logger.log(
      `setPermission: user-scoped install=${install.installId} scope=${body.toolName ?? body.risk ?? ''} permission=${body.permission}`,
    );
    const after = await this.repository.findOwnedInstall(userId, slug);
    return this.presenter.present({
      entry,
      manifest,
      install: after,
      mode: this.readiness.modeOf(slug, manifest),
      appReady: true,
      locale: 'en' as Locale,
    }).tools;
  }

  /** Reads the platform's tools again with this user's own connection (tools that show only after sign-in). */
  async refreshTools(userId: string, slug: string): Promise<InstallToolsOutcome> {
    const install = await this.repository.findOwnedInstall(userId, slug);
    if (install === null) throw this.notFound();
    return this.installTools.refresh(userId, install.installId);
  }

  /** Disconnects: the credential, grants, permissions and the tools this user's sign-in listed are deleted. */
  async disconnect(userId: string, slug: string): Promise<void> {
    const install = await this.repository.findOwnedInstall(userId, slug);
    if (install === null) throw this.notFound();
    // Best effort and before the credential goes (it needs the stored tokens): tell the provider to revoke.
    await this.tokens.revokeAtProvider({
      kind: OAuthOwnerKind.INSTALL,
      userId,
      id: install.installId,
    });
    const removed = await this.repository.deleteInstall(userId, install.installId);
    if (!removed) throw this.notFound();
    this.logger.log(`disconnect: install=${install.installId}`);
  }

  /** The risk of the tool a rule names; null for a rule on a whole risk class. A name that is not listed is 404. */
  private riskFor(tools: readonly ConnectionToolView[], body: PermissionBody): RiskLevel | null {
    if (body.toolName === undefined) return null;
    const tool = tools.find((candidate) => candidate.name === body.toolName);
    if (tool === undefined) {
      throw new NotFoundException({
        message: 'That tool is not on this platform',
        errorCode: ConnectionErrorCode.TOOL_NOT_FOUND,
      });
    }
    return tool.risk;
  }

  private assertAllowed(body: PermissionBody, toolRisk: RiskLevel | null): void {
    if (body.permission !== ToolPermission.ALWAYS) return;
    if (body.risk === RiskLevel.DESTRUCTIVE) {
      throw new BadRequestException({
        message: 'Tools that can delete things are allowed one at a time, not as a group',
        errorCode: ConnectionErrorCode.SCOPE_NOT_ALLOWED,
      });
    }
    // Deleting asks every time, confirmed or not: a tool that deletes cannot be set to "always".
    if (toolRisk === RiskLevel.DESTRUCTIVE) {
      throw new BadRequestException({
        message:
          'A tool that can delete things asks every time and cannot be allowed ahead of time',
        errorCode: ConnectionErrorCode.SCOPE_NOT_ALLOWED,
      });
    }
  }

  private manifestOf(entry: ConnectableEntryRecord): PluginManifest | null {
    const parsed = parsePluginManifest(entry.manifest);
    return parsed.ok ? parsed.manifest : null;
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      message: 'Connection not found',
      errorCode: ConnectionErrorCode.NOT_FOUND,
    });
  }
}
