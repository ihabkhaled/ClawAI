import { Injectable } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { MCP_BEARER_HEADER } from '../../mcp-servers/constants/mcp.constants';
import { OAUTH_STORED_CREDENTIAL_COLUMNS } from '../constants/oauth-query.constants';
import { type CredentialChange } from '../types/oauth-query.types';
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

  async find(owner: OAuthOwner): Promise<StoredOAuthCredential | null> {
    const kind = AuthKind.OAUTH2_PKCE;
    return owner.kind === OAuthOwnerKind.INSTALL
      ? this.prisma.orm.public.PluginCredential.where({
          installId: owner.id,
          userId: owner.userId,
          kind,
        })
          .select(...OAUTH_STORED_CREDENTIAL_COLUMNS)
          .first()
      : this.prisma.orm.public.McpServerCredential.where({
          serverId: owner.id,
          userId: owner.userId,
          kind,
        })
          .select(...OAUTH_STORED_CREDENTIAL_COLUMNS)
          .first();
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
      await this.prisma.orm.public.PluginCredential.upsert({
        create: { ...data, userId: owner.userId, installId: owner.id },
        update: data,
        conflictOn: ['installId'],
      });
      return;
    }
    await this.prisma.orm.public.McpServerCredential.upsert({
      create: { ...data, userId: owner.userId, serverId: owner.id },
      update: data,
      conflictOn: ['serverId'],
    });
  }

  /** Takes the refresh lock of one credential. Exactly one caller wins it until it lapses. */
  async claimRefresh(
    owner: OAuthOwner,
    observed: string,
    now: Date,
    until: Date,
  ): Promise<boolean> {
    const count = await this.change(owner, observed, { refreshLockedUntil: until }, now);
    return count === 1;
  }

  async saveRefreshed(
    owner: OAuthOwner,
    observed: string,
    tokens: SealedTokenSet,
  ): Promise<boolean> {
    const count = await this.change(owner, observed, { ...tokens, refreshLockedUntil: null });
    return count === 1;
  }

  async releaseRefresh(owner: OAuthOwner, observed: string): Promise<void> {
    await this.change(owner, observed, { refreshLockedUntil: null });
  }

  /** Forgets a dead credential, unless it was replaced in the meantime. */
  async deleteUnchanged(owner: OAuthOwner, observed: string): Promise<void> {
    const guard = { userId: owner.userId, ciphertext: observed };
    if (owner.kind === OAuthOwnerKind.INSTALL) {
      await this.prisma.orm.public.PluginCredential.where({
        ...guard,
        installId: owner.id,
      }).deleteAndCount();
      return;
    }
    await this.prisma.orm.public.McpServerCredential.where({
      ...guard,
      serverId: owner.id,
    }).deleteAndCount();
  }

  /** Changes the row only while it still holds `observed`; `lapsedAt` also requires no live refresh lock. */
  private async change(
    owner: OAuthOwner,
    observed: string,
    data: CredentialChange,
    lapsedAt?: Date,
  ): Promise<number> {
    const guard = { userId: owner.userId, ciphertext: observed };
    return owner.kind === OAuthOwnerKind.INSTALL
      ? this.prisma.orm.public.PluginCredential.where({ ...guard, installId: owner.id })
          .with((query) =>
            lapsedAt === undefined
              ? query
              : query.where((row) =>
                  or(row.refreshLockedUntil.isNull(), row.refreshLockedUntil.lt(lapsedAt)),
                ),
          )
          .updateAndCount(data)
      : this.prisma.orm.public.McpServerCredential.where({ ...guard, serverId: owner.id })
          .with((query) =>
            lapsedAt === undefined
              ? query
              : query.where((row) =>
                  or(row.refreshLockedUntil.isNull(), row.refreshLockedUntil.lt(lapsedAt)),
                ),
          )
          .updateAndCount(data);
  }
}
