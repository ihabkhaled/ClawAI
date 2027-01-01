import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow, withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  WorkspaceAction,
  WorkspaceActionCreateInput,
  WorkspaceActionUpdateInput,
} from '../../../generated/prisma';
import type {
  PaginatedWorkspaceActions,
  WorkspaceActionWithConnector,
} from '../types/action.types';
import type { ListActionsQueryDto } from '../dto/list-actions.dto';
import { WorkspaceActionStatus } from '../../../common/enums/workspace-action-status.enum';
import { CONNECTOR_FIELDS } from '../constants/workspace-action.constants';

@Injectable()
export class WorkspaceActionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: WorkspaceActionCreateInput): Promise<WorkspaceAction> {
    return this.prisma.orm.public.WorkspaceAction.create(data);
  }

  async findById(id: string): Promise<WorkspaceActionWithConnector | null> {
    const row = await this.prisma.orm.public.WorkspaceAction.where({ id })
      .include('connector', (connector) => connector.select(...CONNECTOR_FIELDS))
      .first();
    return row === null ? null : withRelation(row, 'connector');
  }

  async findManyByIds(ids: string[], userId: string): Promise<WorkspaceActionWithConnector[]> {
    const rows = await this.prisma.orm.public.WorkspaceAction.where({ userId })
      .where((action) => action.id.in(ids))
      .include('connector', (connector) => connector.select(...CONNECTOR_FIELDS))
      .all();
    return rows.map((row) => withRelation(row, 'connector'));
  }

  async findAllByUser(
    userId: string,
    query: ListActionsQueryDto,
  ): Promise<PaginatedWorkspaceActions> {
    const skip = (query.page - 1) * query.pageSize;
    const { status, connectorId } = query;

    const [rows, total] = await this.prisma.transaction(async (transaction) => {
      const filtered = transaction.orm.public.WorkspaceAction.where({ userId }).with(
        optionalFilters({ status, connectorId }),
      );
      const page = await filtered
        .include('connector', (connector) => connector.select(...CONNECTOR_FIELDS))
        .orderBy((action) => action.requestedAt.desc())
        .offset(skip)
        .limit(query.pageSize)
        .all();
      const counted = await filtered.aggregate((agg) => ({ total: agg.count() }));
      return [page, counted.total] as const;
    });

    return {
      data: rows.map((row) => withRelation(row, 'connector')),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async update(
    id: string,
    data: WorkspaceActionUpdateInput,
  ): Promise<WorkspaceActionWithConnector> {
    const row = await this.prisma.orm.public.WorkspaceAction.where({ id })
      .include('connector', (connector) => connector.select(...CONNECTOR_FIELDS))
      .updateFirst(data);
    return withRelation(requireRow(row, 'WorkspaceAction'), 'connector');
  }

  async expireStalePending(): Promise<number> {
    const result = await this.prisma.orm.public.WorkspaceAction.where({
      status: WorkspaceActionStatus.PENDING_APPROVAL,
    })
      .where((action) => action.expiresAt.lt(new Date()))
      .updateAndCount({ status: WorkspaceActionStatus.EXPIRED });
    return result;
  }
}
