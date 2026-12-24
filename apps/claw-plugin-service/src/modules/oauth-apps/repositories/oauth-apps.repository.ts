import { Injectable } from '@nestjs/common';

import { type OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { toJsonValue } from '../../../common/utilities/to-json-value.utility';
import { type Prisma } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { OAUTH_APP_LIST_MAX } from '../constants/oauth-apps.constants';
import { OAUTH_APP_WITH_SLUGS } from '../constants/oauth-apps-query.constants';
import { type OAuthAppRow } from '../types/oauth-app-query.types';
import {
  type OAuthAppRecord,
  type OAuthAppSaveResult,
  type OAuthAppWrite,
} from '../types/oauth-app.types';

/** The OAuth apps and the slugs they serve. The sealed secret leaves this class only as ciphertext. */
@Injectable()
export class OAuthAppsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<OAuthAppRecord[]> {
    const rows = await this.prisma.pluginOAuthApp.findMany({
      include: OAUTH_APP_WITH_SLUGS,
      orderBy: { name: 'asc' },
      take: OAUTH_APP_LIST_MAX,
    });
    return rows.map((row) => this.toRecord(row));
  }

  async findByName(name: string): Promise<OAuthAppRecord | null> {
    const row = await this.prisma.pluginOAuthApp.findUnique({
      where: { name },
      include: OAUTH_APP_WITH_SLUGS,
    });
    return row === null ? null : this.toRecord(row);
  }

  async findBySlug(slug: string): Promise<(OAuthAppRecord & { keyVersion: number }) | null> {
    const binding = await this.prisma.pluginOAuthAppSlug.findUnique({
      where: { slug },
      select: { app: { include: OAUTH_APP_WITH_SLUGS } },
    });
    return binding === null
      ? null
      : { ...this.toRecord(binding.app), keyVersion: binding.app.keyVersion };
  }

  /** Every slug that has an app, for "is this platform ready". */
  async boundSlugs(): Promise<string[]> {
    const rows = await this.prisma.pluginOAuthAppSlug.findMany({
      select: { slug: true },
      orderBy: { slug: 'asc' },
    });
    return rows.map((row) => row.slug);
  }

  /** Saves the app and its slugs in one transaction; a slug that belongs to another app refuses the whole save. */
  async save(write: OAuthAppWrite): Promise<OAuthAppSaveResult> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.pluginOAuthApp.findUnique({ where: { name: write.name } });
      const taken = await tx.pluginOAuthAppSlug.findFirst({
        where: {
          slug: { in: write.slugs },
          ...(existing === null ? {} : { appId: { not: existing.id } }),
        },
        select: { slug: true },
      });
      if (taken !== null) return { kind: 'SLUG_TAKEN', slug: taken.slug } as const;
      const data = this.dataFrom(write);
      const app =
        existing === null
          ? await tx.pluginOAuthApp.create({ data: this.createFrom(write) })
          : await tx.pluginOAuthApp.update({ where: { id: existing.id }, data });
      await tx.pluginOAuthAppSlug.deleteMany({
        where: { appId: app.id, slug: { notIn: write.slugs } },
      });
      await tx.pluginOAuthAppSlug.createMany({
        data: write.slugs.map((slug) => ({ slug, appId: app.id })),
        skipDuplicates: true,
      });
      const saved = await tx.pluginOAuthApp.findUniqueOrThrow({
        where: { id: app.id },
        include: OAUTH_APP_WITH_SLUGS,
      });
      return { kind: 'SAVED', record: this.toRecord(saved), created: existing === null } as const;
    });
  }

  async deleteByName(name: string): Promise<boolean> {
    const result = await this.prisma.pluginOAuthApp.deleteMany({ where: { name } });
    return result.count === 1;
  }

  private createFrom(write: OAuthAppWrite): Prisma.PluginOAuthAppUncheckedCreateInput {
    return {
      name: write.name,
      clientId: write.clientId,
      secretCiphertext: write.secretCiphertext ?? null,
      keyVersion: write.keyVersion,
      tokenAuthMethod: write.tokenAuthMethod,
      scopeSeparator: write.scopeSeparator,
      extraAuthorizeParams: toJsonValue(write.extraAuthorizeParams),
      usePkce: write.usePkce,
      authorizeUrl: write.authorizeUrl,
      tokenUrl: write.tokenUrl,
      revocationUrl: write.revocationUrl,
      createdBy: write.actorId,
      updatedBy: write.actorId,
    };
  }

  private dataFrom(write: OAuthAppWrite): Prisma.PluginOAuthAppUncheckedUpdateInput {
    return {
      clientId: write.clientId,
      ...(write.secretCiphertext === undefined
        ? {}
        : { secretCiphertext: write.secretCiphertext, keyVersion: write.keyVersion }),
      tokenAuthMethod: write.tokenAuthMethod,
      scopeSeparator: write.scopeSeparator,
      extraAuthorizeParams: toJsonValue(write.extraAuthorizeParams),
      usePkce: write.usePkce,
      authorizeUrl: write.authorizeUrl,
      tokenUrl: write.tokenUrl,
      revocationUrl: write.revocationUrl,
      updatedBy: write.actorId,
    };
  }

  private toRecord(row: OAuthAppRow): OAuthAppRecord {
    return {
      id: row.id,
      name: row.name,
      clientId: row.clientId,
      secretCiphertext: row.secretCiphertext,
      tokenAuthMethod: row.tokenAuthMethod as OAuthTokenAuthMethod,
      scopeSeparator: row.scopeSeparator,
      extraAuthorizeParams: row.extraAuthorizeParams,
      usePkce: row.usePkce,
      authorizeUrl: row.authorizeUrl,
      tokenUrl: row.tokenUrl,
      revocationUrl: row.revocationUrl,
      slugs: row.slugs.map((entry) => entry.slug),
      updatedAt: row.updatedAt,
    };
  }
}
