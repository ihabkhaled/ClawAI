import { optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { WorkspaceObject, WorkspaceObjectCreateInput } from '../../../generated/prisma';
import type { PaginatedWorkspaceObjects, WorkspaceSearchFilters } from '../types/workspace.types';

@Injectable()
export class WorkspaceObjectRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsert(
    connectorId: string,
    _userId: string,
    _provider: string,
    data: WorkspaceObjectCreateInput,
  ): Promise<WorkspaceObject> {
    return this.prisma.orm.public.WorkspaceObject.upsert({
      create: { ...data, connectorId },
      update: {
        title: data.title,
        content: data.content,
        url: data.url,
        authorId: data.authorId,
        metadata: data.metadata,
        externalUpdatedAt: data.externalUpdatedAt,
        updatedAt: new Date(),
      },
      conflictOn: ['connectorId', 'externalId'],
    });
  }

  async findByConnectorId(
    connectorId: string,
    userId: string,
    page: number,
    pageSize: number,
    type?: string,
  ): Promise<PaginatedWorkspaceObjects> {
    return this.findPage({ connectorId, userId }, page, pageSize, type);
  }

  // v3 round 8 — connector-only filter (no userId scoping). For grantee
  // callers where ConnectorAccessService.can(...VIEW) has already
  // authorized the request. Caller MUST run the access check first;
  // this method intentionally trusts its inputs.
  async findByConnectorIdForAuthorizedUser(
    connectorId: string,
    page: number,
    pageSize: number,
    type?: string,
  ): Promise<PaginatedWorkspaceObjects> {
    return this.findPage({ connectorId }, page, pageSize, type);
  }

  async findAllByUserId(
    userId: string,
    page: number,
    pageSize: number,
    type?: string,
  ): Promise<PaginatedWorkspaceObjects> {
    return this.findPage({ userId }, page, pageSize, type);
  }

  // The page and its total come from one transaction, so they describe the same rows.
  private async findPage(
    scope: { userId: string } | { connectorId: string; userId?: string },
    page: number,
    pageSize: number,
    type?: string,
  ): Promise<PaginatedWorkspaceObjects> {
    const [data, total] = await this.prisma.transaction(async (transaction) => {
      const filtered = transaction.orm.public.WorkspaceObject.where(scope).with(
        optionalFilters({ type: type as WorkspaceObject['type'] | undefined }),
      );
      const rows = await filtered
        .orderBy((object) => object.externalUpdatedAt.desc())
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .all();
      const counted = await filtered.aggregate((agg) => ({ total: agg.count() }));
      return [rows, counted.total] as const;
    });
    return { data, total, page, pageSize };
  }

  async findById(id: string, userId: string): Promise<WorkspaceObject | null> {
    return this.prisma.orm.public.WorkspaceObject.where({ id, userId })
      .include('sourceLinks')
      .include('targetLinks')
      .first();
  }

  // v3 round 11 — id-only lookup (no userId filter). For grantee callers
  // where ConnectorAccessService has already authorized access to the
  // object's connector. Caller MUST run the access check first.
  async findByIdForAuthorizedUser(id: string): Promise<WorkspaceObject | null> {
    return this.prisma.orm.public.WorkspaceObject.where({ id })
      .include('sourceLinks')
      .include('targetLinks')
      .first();
  }

  // Phase 10 — resolves any not-yet-resolved links whose externalRef points
  // at the object that just synced (e.g. a GITHUB_PR_REFERENCE link created
  // from another object's content, now that the PR itself has synced).
  // Only ever touches targetObjectId: null rows, so an already-resolved
  // link is never repointed.
  async resolveLinksByExternalRef(
    externalRef: string,
    linkTypes: string[],
    targetObjectId: string,
  ): Promise<number> {
    const result = await this.prisma.orm.public.WorkspaceObjectLink.where({
      externalRef,
      targetObjectId: null,
    })
      .where((link) => link.linkType.in(linkTypes))
      .updateAndCount({ targetObjectId });
    return result;
  }

  async countByConnectorId(connectorId: string): Promise<number> {
    return this.prisma.orm.public.WorkspaceObject.where({ connectorId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async deleteByConnectorId(connectorId: string): Promise<void> {
    await this.prisma.orm.public.WorkspaceObject.where({ connectorId }).deleteAndCount();
  }

  async search(
    userId: string,
    query: string,
    limit: number,
    filters?: WorkspaceSearchFilters,
  ): Promise<WorkspaceObject[]> {
    const types = filters?.types as WorkspaceObject['type'][] | undefined;
    const providers = filters?.providers as WorkspaceObject['provider'][] | undefined;
    return this.prisma.orm.public.WorkspaceObject.where({ userId })
      .where((object) => or(object.title.ilike(`%${query}%`), object.content.ilike(`%${query}%`)))
      .with((q) =>
        types !== undefined && types.length > 0 ? q.where((object) => object.type.in(types)) : q,
      )
      .with((q) =>
        providers !== undefined && providers.length > 0
          ? q.where((object) => object.provider.in(providers))
          : q,
      )
      .orderBy((object) => object.externalUpdatedAt.desc())
      .limit(limit)
      .all();
  }

  async createLink(
    sourceObjectId: string,
    externalRef: string,
    linkType: string,
    targetObjectId?: string,
    confidence?: number,
  ): Promise<void> {
    await this.prisma.orm.public.WorkspaceObjectLink.create({
      sourceObjectId,
      targetObjectId,
      externalRef,
      linkType,
      confidence: confidence ?? 1.0,
    });
  }
}
