import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { MCP_BEARER_HEADER } from '../../mcp-servers/constants/mcp.constants';
import { OAUTH_STORED_CREDENTIAL_SELECT } from '../constants/oauth-query.constants';
import { type CredentialChange, type CredentialGuard } from '../types/oauth-query.types';
import {
  type OAuthOwner,
  type SealedTokenSet,
  type StoredOAuthCredential,
} from '../types/oauth.types';

/**
 * The sealed OAuth tokens, in the same two tables as every other plugin credential. Every query names
 * the user, and every change after the first save is conditional on the ciphertext that was read, so
 * a newer sign-in or another replica's refresh is never overwritten.
 */
@Injectable()
export class OAuthCredentialsRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(owner: OAuthOwner): Promise<StoredOAuthCredential | null> {
    const select = OAUTH_STORED_CREDENTIAL_SELECT;
    const kind = AuthKind.OAUTH2_PKCE;
    return owner.kind === OAuthOwnerKind.INSTALL
      ? this.prisma.pluginCredential.findFirst({
          where: { installId: owner.id, userId: owner.userId, kind },
          select,
        })
      : this.prisma.mcpServerCredential.findFirst({
          where: { serverId: owner.id, userId: owner.userId, kind },
          select,
        });
  }

  /** Stores (or replaces) the tokens of a target the caller has already proven they own. */
  async save(owner: OAuthOwner, tokens: SealedTokenSet): Promise<void> {
    const data = {
      ...tokens,
      kind: AuthKind.OAUTH2_PKCE,
      headerName: MCP_BEARER_HEADER,
      refreshLockedUntil: null,
    };
    if (owner.kind === OAuthOwnerKind.INSTALL) {
      await this.prisma.pluginCredential.upsert({
        where: { installId: owner.id },
        create: { ...data, userId: owner.userId, installId: owner.id },
        update: data,
      });
      return;
    }
    await this.prisma.mcpServerCredential.upsert({
      where: { serverId: owner.id },
      create: { ...data, userId: owner.userId, serverId: owner.id },
      update: data,
    });
  }

  /** Takes the refresh lock of one credential. Exactly one caller wins it until it lapses. */
  async claimRefresh(
    owner: OAuthOwner,
    observed: string,
    now: Date,
    until: Date,
  ): Promise<boolean> {
    const count = await this.change(
      owner,
      {
        ciphertext: observed,
        OR: [{ refreshLockedUntil: null }, { refreshLockedUntil: { lt: now } }],
      },
      { refreshLockedUntil: until },
    );
    return count === 1;
  }

  async saveRefreshed(
    owner: OAuthOwner,
    observed: string,
    tokens: SealedTokenSet,
  ): Promise<boolean> {
    const count = await this.change(
      owner,
      { ciphertext: observed },
      { ...tokens, refreshLockedUntil: null },
    );
    return count === 1;
  }

  async releaseRefresh(owner: OAuthOwner, observed: string): Promise<void> {
    await this.change(owner, { ciphertext: observed }, { refreshLockedUntil: null });
  }

  /** Forgets a dead credential, unless it was replaced in the meantime. */
  async deleteUnchanged(owner: OAuthOwner, observed: string): Promise<void> {
    const guard = { userId: owner.userId, ciphertext: observed };
    if (owner.kind === OAuthOwnerKind.INSTALL) {
      await this.prisma.pluginCredential.deleteMany({ where: { ...guard, installId: owner.id } });
      return;
    }
    await this.prisma.mcpServerCredential.deleteMany({ where: { ...guard, serverId: owner.id } });
  }

  private async change(
    owner: OAuthOwner,
    guard: CredentialGuard,
    data: CredentialChange,
  ): Promise<number> {
    const where = { ...guard, userId: owner.userId };
    const result =
      owner.kind === OAuthOwnerKind.INSTALL
        ? await this.prisma.pluginCredential.updateMany({
            where: { ...where, installId: owner.id },
            data,
          })
        : await this.prisma.mcpServerCredential.updateMany({
            where: { ...where, serverId: owner.id },
            data,
          });
    return result.count;
  }
}
