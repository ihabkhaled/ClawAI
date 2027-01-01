import { requireRow, withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { type OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { toJsonValue } from '../../../common/utilities/to-json-value.utility';
import {
  type PluginOAuthAppCreateInput,
  type PluginOAuthAppUpdateInput,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { OAUTH_APP_LIST_MAX } from '../constants/oauth-apps.constants';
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
    const rows = await this.prisma.orm.public.PluginOAuthApp.include('slugs', (slugs) =>
      slugs.select('slug').orderBy((slug) => slug.slug.asc()),
    )
      .orderBy((app) => app.name.asc())
      .limit(OAUTH_APP_LIST_MAX)
      .all();
    return rows.map((row) => this.toRecord(row));
  }

  async findByName(name: string): Promise<OAuthAppRecord | null> {
    const row = await this.prisma.orm.public.PluginOAuthApp.where({ name })
      .include('slugs', (slugs) => slugs.select('slug').orderBy((slug) => slug.slug.asc()))
      .first();
    return row === null ? null : this.toRecord(row);
  }

  async findBySlug(slug: string): Promise<(OAuthAppRecord & { keyVersion: number }) | null> {
    const binding = await this.prisma.orm.public.PluginOAuthAppSlug.where({ slug })
      .include('app', (app) =>
        app.include('slugs', (slugs) => slugs.select('slug').orderBy((row) => row.slug.asc())),
      )
      .first();
    if (binding === null) return null;
    const { app } = withRelation(binding, 'app');
    return { ...this.toRecord(app), keyVersion: app.keyVersion };
  }

  /** Every slug that has an app, for "is this platform ready". */
  async boundSlugs(): Promise<string[]> {
    const rows = await this.prisma.orm.public.PluginOAuthAppSlug.select('slug')
      .orderBy((slug) => slug.slug.asc())
      .all();
    return rows.map((row) => row.slug);
  }

  /** Saves the app and its slugs in one transaction; a slug that belongs to another app refuses the whole save. */
  async save(write: OAuthAppWrite): Promise<OAuthAppSaveResult> {
    return this.prisma.transaction(async (tx) => {
      const existing = await tx.orm.public.PluginOAuthApp.where({ name: write.name }).first();
      const taken = await tx.orm.public.PluginOAuthAppSlug.where((slug) =>
        slug.slug.in(write.slugs),
      )
        .with((query) =>
          existing === null ? query : query.where((slug) => slug.appId.neq(existing.id)),
        )
        .select('slug')
        .first();
      if (taken !== null) return { kind: 'SLUG_TAKEN', slug: taken.slug } as const;
      const data = this.dataFrom(write);
      const app =
        existing === null
          ? await tx.orm.public.PluginOAuthApp.create(this.createFrom(write))
          : requireRow(
              await tx.orm.public.PluginOAuthApp.where({ id: existing.id }).updateFirst(data),
              'PluginOAuthApp',
            );
      await tx.orm.public.PluginOAuthAppSlug.where({ appId: app.id })
        .where((slug) => slug.slug.notIn(write.slugs))
        .deleteAndCount();
      await tx.orm.public.PluginOAuthAppSlug.createAndCount(
        write.slugs.map((slug) => ({ slug, appId: app.id })),
        { onConflict: 'skip' },
      );
      const saved = requireRow(
        await tx.orm.public.PluginOAuthApp.where({ id: app.id })
          .include('slugs', (slugs) => slugs.select('slug').orderBy((slug) => slug.slug.asc()))
          .first(),
        'PluginOAuthApp',
      );
      return { kind: 'SAVED', record: this.toRecord(saved), created: existing === null } as const;
    });
  }

  async deleteByName(name: string): Promise<boolean> {
    const result = await this.prisma.orm.public.PluginOAuthApp.where({ name }).deleteAndCount();
    return result === 1;
  }

  private createFrom(write: OAuthAppWrite): PluginOAuthAppCreateInput {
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

  private dataFrom(write: OAuthAppWrite): PluginOAuthAppUpdateInput {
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
