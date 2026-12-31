import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { TerminalCommandStatus } from '../../../common/enums/terminal-command-status.enum';
import type {
  TerminalCommand,
  TerminalCommandCreateInput,
  TerminalCommandUpdateInput,
} from '../../../generated/prisma';
import type { PaginatedCommands } from '../types/agent.types';
import type { ListCommandsQueryDto } from '../dto/list-commands-query.dto';

@Injectable()
export class AgentCommandRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: TerminalCommandCreateInput): Promise<TerminalCommand> {
    return this.prisma.orm.public.TerminalCommand.create(data);
  }

  async findById(id: string): Promise<TerminalCommand | null> {
    return this.prisma.orm.public.TerminalCommand.where({ id }).first();
  }

  async findAll(query: ListCommandsQueryDto, userId: string): Promise<PaginatedCommands> {
    const skip = (query.page - 1) * query.pageSize;
    const [data, total] = await this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.TerminalCommand.where({ userId }).with(
        optionalFilters({ sessionId: query.sessionId, status: query.status }),
      );
      const rows = await matching
        .orderBy((command) => command.requestedAt.desc())
        .offset(skip)
        .limit(query.pageSize)
        .all();
      const count = await matching.aggregate((agg) => ({ total: agg.count() }));
      return [rows, count.total] as const;
    });
    return { data, total, page: query.page, pageSize: query.pageSize };
  }

  async findApprovedForSession(sessionId: string): Promise<TerminalCommand[]> {
    return this.prisma.orm.public.TerminalCommand.where({
      sessionId,
      status: TerminalCommandStatus.APPROVED,
    })
      .where((command) => command.expiresAt.gt(new Date()))
      .orderBy((command) => command.approvedAt.asc())
      .limit(5)
      .all();
  }

  async update(id: string, data: TerminalCommandUpdateInput): Promise<TerminalCommand> {
    return this.prisma.orm.public.TerminalCommand.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'TerminalCommand'));
  }

  async tryStartExecution(id: string, sessionId: string): Promise<TerminalCommand | null> {
    const result = await this.prisma.orm.public.TerminalCommand.where({
      id,
      sessionId,
      status: TerminalCommandStatus.APPROVED,
    }).updateAndCount({ status: TerminalCommandStatus.EXECUTING, startedAt: new Date() });
    return result === 0 ? null : this.prisma.orm.public.TerminalCommand.where({ id }).first();
  }

  async expireStaleCommands(before: Date): Promise<number> {
    const result = await this.prisma.orm.public.TerminalCommand.where({
      status: TerminalCommandStatus.PENDING_APPROVAL,
    })
      .where((command) => command.expiresAt.lt(before))
      .updateAndCount({ status: TerminalCommandStatus.EXPIRED });
    return result;
  }

  async resetStuckExecuting(before: Date): Promise<number> {
    const result = await this.prisma.orm.public.TerminalCommand.where({
      status: TerminalCommandStatus.EXECUTING,
    })
      .where((command) => command.startedAt.lt(before))
      .updateAndCount({
        status: TerminalCommandStatus.FAILED,
        stderr: 'Command timed out during execution',
      });
    return result;
  }
}
