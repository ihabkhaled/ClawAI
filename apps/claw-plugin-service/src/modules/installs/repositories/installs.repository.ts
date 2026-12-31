import { requireRow, withRelation } from '@claw/shared-utilities';
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { toJsonValue } from '../../../common/utilities/to-json-value.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  INSTALL_CREDENTIAL_COLUMNS,
  INSTALL_VERSION_COLUMNS,
} from '../constants/install-query.constants';
import { INSTALLS_LIST_MAX } from '../constants/installs.constants';
import {
  type CreateInstallInput,
  type CreateInstallOutcome,
  type InstallEntryRecord,
  type InstallRecord,
  type InstallRow,
  type UpdateInstallInput,
} from '../types/install.types';
import { mapInstallRow } from '../utilities/map-install-row.utility';

@Injectable()
export class InstallsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The install when it belongs to the user; another user's id is indistinguishable from none. */
  async findOwned(id: string, userId: string): Promise<InstallRecord | null> {
    const row = await this.prisma.orm.public.PluginInstall.where({ id, userId })
      .include('plugin')
      .include('version', (version) => version.select(...INSTALL_VERSION_COLUMNS))
      .include('credential', (credential) => credential.select(...INSTALL_CREDENTIAL_COLUMNS))
      .include('consents')
      .first();
    if (row === null) return null;
    const [record] = await this.hydrate([withRelation(row, 'version')]);
    return record ?? null;
  }

  async findAllOwned(userId: string): Promise<InstallRecord[]> {
    const rows = await this.prisma.orm.public.PluginInstall.where({ userId })
      .include('plugin')
      .include('version', (version) => version.select(...INSTALL_VERSION_COLUMNS))
      .include('credential', (credential) => credential.select(...INSTALL_CREDENTIAL_COLUMNS))
      .include('consents')
      .orderBy([(install) => install.installedAt.desc(), (install) => install.id.asc()])
      .limit(INSTALLS_LIST_MAX)
      .all();
    return this.hydrate(rows.map((row) => withRelation(row, 'version')));
  }

  async findEntryForInstall(slug: string): Promise<InstallEntryRecord | null> {
    const entry = await this.prisma.orm.public.PluginCatalogEntry.where({ slug })
      .include('versions', (versions) => versions.select(...INSTALL_VERSION_COLUMNS))
      .first();
    if (entry === null) return null;
    return {
      id: entry.id,
      slug: entry.slug,
      status: CatalogStatus[entry.status],
      globallyEnabled: entry.globallyEnabled,
      currentVersionId: entry.currentVersionId,
      allowedPlanSlugs: [...entry.allowedPlanSlugs],
      versions: [...entry.versions],
    };
  }

  /**
   * Creates the install unless the user already has it or is at the plan cap. The count and the
   * insert share one transaction behind a per-user advisory lock, so two parallel installs cannot
   * both slip under the cap.
   */
  async createWithinCap(
    input: CreateInstallInput,
    cap: number | null,
  ): Promise<CreateInstallOutcome> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${input.userId}))`.affectedCount().build(),
      );
      const existing = await tx.orm.public.PluginInstall.where({
        userId: input.userId,
        pluginId: input.pluginId,
      })
        .select('id')
        .first();
      if (existing !== null) return { kind: 'DUPLICATE' } as const;
      const current = (
        await tx.orm.public.PluginInstall.where({ userId: input.userId }).aggregate((agg) => ({
          total: agg.count(),
        }))
      ).total;
      if (cap !== null && current >= cap) return { kind: 'LIMIT', current } as const;
      // createMany + skipDuplicates answers a lost race with a zero count instead of an error.
      const installId = randomUUID();
      const created = await tx.orm.public.PluginInstall.createAndCount(
        [
          {
            id: installId,
            userId: input.userId,
            pluginId: input.pluginId,
            versionId: input.versionId,
            settings: toJsonValue(input.settings),
          },
        ],
        { onConflict: 'skip' },
      );
      if (created === 0) return { kind: 'DUPLICATE' } as const;
      requireRow(
        await tx.orm.public.PluginCatalogEntry.where({ id: input.pluginId }).updateFirst(
          (entry, { fns }) => ({
            installCount: fns.add(entry.installCount, 1),
          }),
        ),
        'PluginCatalogEntry',
      );
      return { kind: 'CREATED', installId } as const;
    });
  }

  async update(
    id: string,
    userId: string,
    input: UpdateInstallInput,
  ): Promise<InstallRecord | null> {
    const result = await this.prisma.orm.public.PluginInstall.where({ id, userId }).updateAndCount({
      ...(input.status === undefined ? {} : { status: input.status }),
      ...(input.settings === undefined ? {} : { settings: toJsonValue(input.settings) }),
    });
    return result === 0 ? null : this.findOwned(id, userId);
  }

  /** Deletes the install (consents and the credential cascade) and gives the count back. */
  async remove(id: string, userId: string): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const install = await tx.orm.public.PluginInstall.where({ id, userId })
        .select('pluginId')
        .first();
      if (install === null) return false;
      requireRow(await tx.orm.public.PluginInstall.where({ id }).deleteFirst(), 'PluginInstall');
      await tx.orm.public.PluginCatalogEntry.where({ id: install.pluginId })
        .where((entry) => entry.installCount.gt(0))
        .updateAndCount((entry, { fns }) => ({
          installCount: fns.subtract(entry.installCount, 1),
        }));
      return true;
    });
  }

  /** Adds each plugin's current version number; a plugin without one reads as null. */
  private async hydrate(rows: InstallRow[]): Promise<InstallRecord[]> {
    if (rows.length === 0) return [];
    const currentIds = rows
      .map((row) => row.plugin.currentVersionId)
      .filter((id): id is string => id !== null);
    const current = await this.prisma.orm.public.PluginVersion.where((version) =>
      version.id.in(currentIds),
    )
      .select('id', 'version')
      .all();
    const versionById = new Map(current.map((version) => [version.id, version.version]));
    return rows.map((row) =>
      mapInstallRow(row, versionById.get(row.plugin.currentVersionId ?? '') ?? null),
    );
  }
}
