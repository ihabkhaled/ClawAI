import { Injectable, Logger } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { ConnectNextStep } from '../../../common/enums/connect-state.enum';
import { PluginInstallsService } from '../../installs/services/plugin-installs.service';
import { ConnectSignInPort } from '../ports/connect-sign-in.port';
import { PlatformsRepository } from '../repositories/platforms.repository';
import { isConnected } from '../utilities/is-connected.utility';
import type {
  ConnectBegin,
  ConnectRequestRow,
  PlatformEntryRecord,
} from '../types/connect-request.types';
import { entryFacts } from '../utilities/platform-readiness.utility';

/**
 * What the Connect choice does: installs the platform for the user when they do not have it, then either
 * finishes (public, or already signed in), asks for a key, or starts the provider sign-in. Never takes an
 * address from the browser: the sign-in start builds it from the curated entry.
 */
@Injectable()
export class ConnectFlowManager {
  private readonly logger = new Logger(ConnectFlowManager.name);

  constructor(
    private readonly platforms: PlatformsRepository,
    private readonly installs: PluginInstallsService,
    private readonly signIn: ConnectSignInPort,
  ) {}

  async begin(
    userId: string,
    row: ConnectRequestRow,
    entry: PlatformEntryRecord,
  ): Promise<ConnectBegin> {
    const facts = entryFacts(entry);
    const authKind = facts?.authKind ?? AuthKind.NONE;
    const installId = await this.ensureInstall(userId, row.slug);
    const installed = (await this.platforms.installsOf(userId)).find(
      (install) => install.slug === row.slug,
    );
    if (isConnected(authKind, installed)) return { nextStep: ConnectNextStep.CONNECTED, installId };
    if (authKind !== AuthKind.OAUTH2_PKCE) {
      return { nextStep: ConnectNextStep.ENTER_CREDENTIAL, installId };
    }
    if (facts === null) return { nextStep: ConnectNextStep.NEEDS_ADMIN_SETUP, installId };
    try {
      const signIn = await this.signIn.startForInstall(userId, installId, row.id);
      return { nextStep: ConnectNextStep.SIGN_IN, installId, signIn };
    } catch {
      // No app, an unusable address or no sign-in service: the user is told an admin must finish setup.
      this.logger.warn(`begin: sign-in for ${row.slug} could not start`);
      return { nextStep: ConnectNextStep.NEEDS_ADMIN_SETUP, installId };
    }
  }

  /** The user's install of this platform, created (or switched back on) when needed. */
  private async ensureInstall(userId: string, slug: string): Promise<string> {
    const existing = (await this.platforms.installsOf(userId)).find(
      (install) => install.slug === slug,
    );
    if (existing === undefined) {
      return (await this.installs.install(userId, { slug }, undefined)).id;
    }
    if (!existing.enabled) {
      await this.installs.update(userId, existing.id, { enabled: true }, undefined);
    }
    return existing.id;
  }
}
