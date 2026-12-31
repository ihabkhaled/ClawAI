import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { type WorkspaceProvider } from '@claw/shared-types';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { WorkspaceConnectorStatus as WorkspaceConnectorStatusEnum } from '../../../common/enums/workspace-connector-status.enum';
import { WorkspaceSyncStatus as WorkspaceSyncStatusEnum } from '../../../common/enums/workspace-sync-status.enum';
import type {
  WorkspaceConnector,
  WorkspaceConnectorCreateInput,
  WorkspaceConnectorUpdateInput,
  WorkspaceHealthEvent,
  WorkspaceHealthEventCreateInput,
  WorkspaceSyncRun,
  WorkspaceSyncRunCreateInput,
  WorkspaceSyncRunUpdateInput,
} from '../../../generated/prisma';
import type {
  PaginatedWorkspaceConnectors,
  WorkspaceConnectorWithStats,
} from '../types/workspace.types';
import type { ScheduleCandidateFields, StaleCandidateFields } from '../types/sync-cadence.types';
import { toConnectorWithStats } from '../utilities/connector-stats.utility';
import type { ListWorkspaceConnectorsQueryDto } from '../dto/list-workspace-connectors-query.dto';

@Injectable()
export class WorkspaceConnectorRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: WorkspaceConnectorCreateInput): Promise<WorkspaceConnector> {
    return this.prisma.orm.public.WorkspaceConnector.create(data);
  }

  async createWithinLimit(
    userId: string,
    data: WorkspaceConnectorCreateInput,
    limit: number | null,
  ): Promise<WorkspaceConnector | null> {
    return this.prisma.transaction(async (transaction) => {
      await transaction.execute(
        transaction.raw
          .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`workspace:${userId}`}, 0))`
          .affectedCount()
          .build(),
      );
      if (
        limit !== null &&
        (
          await transaction.orm.public.WorkspaceConnector.where({ userId }).aggregate((agg) => ({
            total: agg.count(),
          }))
        ).total >= limit
      )
        return null;
      return transaction.orm.public.WorkspaceConnector.create(data);
    });
  }

  async findById(id: string): Promise<WorkspaceConnector | null> {
    return this.prisma.orm.public.WorkspaceConnector.where({ id }).first();
  }

  // Phase 12 — batch lookup for "connectors shared with me": one query for
  // every connector referenced by the caller's grant rows, instead of N.
  async findManyByIds(ids: string[]): Promise<WorkspaceConnector[]> {
    return ids.length === 0
      ? []
      : this.prisma.orm.public.WorkspaceConnector.where((connector) => connector.id.in(ids)).all();
  }

  async findByIdWithStats(id: string): Promise<WorkspaceConnectorWithStats | null> {
    const row = await this.prisma.orm.public.WorkspaceConnector.where({ id })
      .include('healthEvents', (events) =>
        events.combine({
          latest: events.orderBy((event) => event.checkedAt.desc()).limit(1),
          total: events.count(),
        }),
      )
      .include('syncRuns', (runs) => runs.count())
      .first();
    return row === null ? null : toConnectorWithStats(row);
  }

  /**
   * The user's usable connectors for these providers.
   *
   * Scoped to userId in the query itself — a mention resolver must never be
   * able to reach another user's connector, and the safest place to guarantee
   * that is the same WHERE clause that selects the rows.
   *
   * CONNECTED and enabled only. A connector that is PENDING_AUTH, PAUSED or
   * DISCONNECTED cannot perform work, and offering it would produce a failure
   * at execution time instead of an honest "not connected" now.
   */
  async findUsableByUserAndProviders(
    userId: string,
    providers: readonly WorkspaceProvider[],
  ): Promise<WorkspaceConnector[]> {
    if (providers.length === 0) {
      return [];
    }
    return this.prisma.orm.public.WorkspaceConnector.where({
      userId,
      status: WorkspaceConnectorStatusEnum.CONNECTED,
      isEnabled: true,
    })
      .where((connector) => connector.provider.in([...providers]))
      .orderBy((connector) => connector.createdAt.desc())
      .all();
  }

  async findAllByUser(
    userId: string,
    query: ListWorkspaceConnectorsQueryDto,
  ): Promise<PaginatedWorkspaceConnectors> {
    const skip = (query.page - 1) * query.pageSize;
    const { provider, status, isEnabled } = query;

    const [rows, total] = await this.prisma.transaction(async (transaction) => {
      const filtered = transaction.orm.public.WorkspaceConnector.where({ userId }).with(
        optionalFilters({ provider, status, isEnabled }),
      );
      const page = await filtered
        .include('healthEvents', (events) =>
          events.combine({
            latest: events.orderBy((event) => event.checkedAt.desc()).limit(1),
            total: events.count(),
          }),
        )
        .include('syncRuns', (runs) => runs.count())
        .orderBy((connector) => connector.createdAt.desc())
        .offset(skip)
        .limit(query.pageSize)
        .all();
      const counted = await filtered.aggregate((agg) => ({ total: agg.count() }));
      return [page, counted.total] as const;
    });

    return {
      data: rows.map((row) => toConnectorWithStats(row)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async update(id: string, data: WorkspaceConnectorUpdateInput): Promise<WorkspaceConnector> {
    return this.prisma.orm.public.WorkspaceConnector.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'WorkspaceConnector'));
  }

  async delete(id: string): Promise<WorkspaceConnector> {
    return this.prisma.orm.public.WorkspaceConnector.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'WorkspaceConnector'));
  }

  async createSyncRun(data: WorkspaceSyncRunCreateInput): Promise<WorkspaceSyncRun> {
    return this.prisma.orm.public.WorkspaceSyncRun.create(data);
  }

  async updateSyncRun(id: string, data: WorkspaceSyncRunUpdateInput): Promise<WorkspaceSyncRun> {
    return this.prisma.orm.public.WorkspaceSyncRun.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'WorkspaceSyncRun'));
  }

  async findSyncRunsByConnectorId(connectorId: string, limit: number): Promise<WorkspaceSyncRun[]> {
    return this.prisma.orm.public.WorkspaceSyncRun.where({ connectorId })
      .orderBy((run) => run.startedAt.desc())
      .limit(limit)
      .all();
  }

  async createHealthEvent(data: WorkspaceHealthEventCreateInput): Promise<WorkspaceHealthEvent> {
    return this.prisma.orm.public.WorkspaceHealthEvent.create(data);
  }

  async findLatestHealthEvent(connectorId: string): Promise<WorkspaceHealthEvent | null> {
    return this.prisma.orm.public.WorkspaceHealthEvent.where({ connectorId })
      .orderBy((event) => event.checkedAt.desc())
      .first();
  }

  async findHealthEventsByConnectorId(
    connectorId: string,
    limit: number,
  ): Promise<WorkspaceHealthEvent[]> {
    return this.prisma.orm.public.WorkspaceHealthEvent.where({ connectorId })
      .orderBy((event) => event.checkedAt.desc())
      .limit(limit)
      .all();
  }

  async getObjectCount(connectorId: string): Promise<number> {
    return this.prisma.orm.public.WorkspaceObject.where({ connectorId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * Connectors the scheduler might tick on this pass: enabled, not paused
   * and not in PENDING_AUTH / DISCONNECTED. Returns minimal projection.
   */
  async findScheduleCandidates(): Promise<
    Array<Pick<WorkspaceConnector, ScheduleCandidateFields>>
  > {
    return this.prisma.orm.public.WorkspaceConnector.where({ isEnabled: true })
      .where((connector) =>
        connector.status.notIn([
          WorkspaceConnectorStatusEnum.PAUSED,
          WorkspaceConnectorStatusEnum.PENDING_AUTH,
          WorkspaceConnectorStatusEnum.DISCONNECTED,
        ]),
      )
      .select(
        'id',
        'userId',
        'provider',
        'status',
        'syncIntervalSeconds',
        'lastSyncAt',
        'lastTickAt',
      )
      .all();
  }

  async findStaleCandidates(
    olderThan: Date,
  ): Promise<Array<Pick<WorkspaceConnector, StaleCandidateFields>>> {
    return this.prisma.orm.public.WorkspaceConnector.where({ isEnabled: true })
      .where((connector) =>
        and(
          connector.status.in([
            WorkspaceConnectorStatusEnum.CONNECTED,
            WorkspaceConnectorStatusEnum.DEGRADED,
          ]),
          or(connector.lastSyncAt.lt(olderThan), connector.lastSyncAt.isNull()),
        ),
      )
      .select('id', 'userId', 'provider', 'status', 'lastSyncAt', 'syncIntervalSeconds')
      .all();
  }

  async findInFlightRun(connectorId: string): Promise<WorkspaceSyncRun | null> {
    return this.prisma.orm.public.WorkspaceSyncRun.where({
      connectorId,
      status: WorkspaceSyncStatusEnum.RUNNING,
    })
      .orderBy((run) => run.startedAt.desc())
      .first();
  }

  async markOrphanedRunsAsFailed(olderThan: Date, reason: string): Promise<number> {
    return this.prisma.orm.public.WorkspaceSyncRun.where({
      status: WorkspaceSyncStatusEnum.RUNNING,
    })
      .where((run) => run.startedAt.lt(olderThan))
      .updateAndCount({
        status: WorkspaceSyncStatusEnum.FAILED,
        completedAt: new Date(),
        errorCode: 'OrphanedRunRecovered',
        errorMessage: reason,
      });
  }

  async updateCadence(connectorId: string, intervalSeconds: number): Promise<WorkspaceConnector> {
    return this.prisma.orm.public.WorkspaceConnector.where({ id: connectorId })
      .updateFirst({ syncIntervalSeconds: intervalSeconds })
      .then((row) => requireRow(row, 'WorkspaceConnector'));
  }

  async markPaused(connectorId: string, reason: string | null): Promise<WorkspaceConnector> {
    return this.prisma.orm.public.WorkspaceConnector.where({ id: connectorId })
      .updateFirst({
        status: WorkspaceConnectorStatusEnum.PAUSED,
        pausedAt: new Date(),
        pauseReason: reason ?? undefined,
      })
      .then((row) => requireRow(row, 'WorkspaceConnector'));
  }

  async markResumed(connectorId: string): Promise<WorkspaceConnector> {
    return this.prisma.orm.public.WorkspaceConnector.where({ id: connectorId })
      .updateFirst({
        status: WorkspaceConnectorStatusEnum.CONNECTED,
        pausedAt: null,
        pauseReason: null,
      })
      .then((row) => requireRow(row, 'WorkspaceConnector'));
  }

  async markDegraded(connectorId: string, reason: string): Promise<WorkspaceConnector> {
    return this.prisma.orm.public.WorkspaceConnector.where({ id: connectorId })
      .updateFirst({ status: WorkspaceConnectorStatusEnum.DEGRADED, statusReason: reason })
      .then((row) => requireRow(row, 'WorkspaceConnector'));
  }

  async markTick(connectorId: string, tickedAt: Date): Promise<void> {
    requireRow(
      await this.prisma.orm.public.WorkspaceConnector.where({ id: connectorId }).updateFirst({
        lastTickAt: tickedAt,
      }),
      'WorkspaceConnector',
    );
  }
}
