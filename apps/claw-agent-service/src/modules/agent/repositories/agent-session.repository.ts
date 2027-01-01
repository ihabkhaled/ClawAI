import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { AgentSessionStatus } from '../../../common/enums/agent-session-status.enum';
import type {
  AgentSession,
  AgentSessionCreateInput,
  AgentSessionUpdateInput,
} from '../../../generated/prisma';
import type { AgentSessionWithCounts, PaginatedAgentSessions } from '../types/agent.types';
import type { ListSessionsQueryDto } from '../dto/list-sessions-query.dto';

@Injectable()
export class AgentSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: AgentSessionCreateInput): Promise<AgentSession> {
    return this.prisma.orm.public.AgentSession.create(data);
  }

  async findById(id: string): Promise<AgentSessionWithCounts | null> {
    const result = await this.prisma.orm.public.AgentSession.where({ id })
      .include('commands', (commands) => commands.count())
      .include('repos', (repos) => repos.count())
      .include('fileEvents', (events) => events.count())
      .first();
    return result === null ? null : this.toPublicWithCounts(result);
  }

  async findBySessionKey(sessionKey: string): Promise<AgentSession | null> {
    return this.prisma.orm.public.AgentSession.where({ sessionKey }).first();
  }

  async findAllByUser(
    userId: string,
    query: ListSessionsQueryDto,
  ): Promise<PaginatedAgentSessions> {
    const skip = (query.page - 1) * query.pageSize;
    const [data, total] = await this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.AgentSession.where({ userId }).with(
        optionalFilters({ status: query.status }),
      );
      const rows = await matching
        .include('commands', (commands) => commands.count())
        .include('repos', (repos) => repos.count())
        .include('fileEvents', (events) => events.count())
        .orderBy((session) => session.connectedAt.desc())
        .offset(skip)
        .limit(query.pageSize)
        .all();
      const count = await matching.aggregate((agg) => ({ total: agg.count() }));
      return [rows, count.total] as const;
    });
    // Strip sessionKey from every record: never expose in list responses
    const safeData = data.map((row) => this.toPublicWithCounts(row));
    return { data: safeData, total, page: query.page, pageSize: query.pageSize };
  }

  async update(id: string, data: AgentSessionUpdateInput): Promise<AgentSession> {
    return this.prisma.orm.public.AgentSession.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'AgentSession'));
  }

  async updateHeartbeat(id: string): Promise<AgentSession> {
    return this.prisma.orm.public.AgentSession.where({ id })
      .updateFirst({ lastHeartbeatAt: new Date() })
      .then((row) => requireRow(row, 'AgentSession'));
  }

  async findStaleSessions(cutoff: Date): Promise<AgentSession[]> {
    const rows = await this.prisma.orm.public.AgentSession.where({
      status: AgentSessionStatus.CONNECTED,
    })
      .where((session) =>
        or(
          session.lastHeartbeatAt.lt(cutoff),
          and(session.lastHeartbeatAt.isNull(), session.connectedAt.lt(cutoff)),
        ),
      )
      .select('id')
      .all();
    return rows as AgentSession[];
  }

  async markExpired(ids: string[]): Promise<number> {
    const result = await this.prisma.orm.public.AgentSession.where((session) =>
      session.id.in(ids),
    ).updateAndCount({ status: AgentSessionStatus.EXPIRED, disconnectedAt: new Date() });
    return result;
  }

  async findConnectedForDevice(deviceId: string): Promise<AgentSession[]> {
    return this.prisma.orm.public.AgentSession.where({
      deviceId,
      status: AgentSessionStatus.CONNECTED,
    })
      .orderBy((session) => session.lastHeartbeatAt.desc())
      .all();
  }

  private toPublicWithCounts(
    row: AgentSession & { commands: number; repos: number; fileEvents: number },
  ): AgentSessionWithCounts {
    const { sessionKey: _sk, commands, repos, fileEvents, ...rest } = row;
    return { ...rest, _count: { commands, repos, fileEvents } };
  }
}
