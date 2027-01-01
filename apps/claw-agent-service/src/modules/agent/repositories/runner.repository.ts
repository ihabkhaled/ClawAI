import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { PrismaModels } from '../../../generated/prisma/client';
import { AgentSessionStatus } from '../../../common/enums/agent-session-status.enum';
import {
  RUNNER_COLUMNS,
  RUNNER_LIST_LIMIT,
  RUNNER_METADATA_KIND,
} from '../constants/runner.constants';
import type {
  RunnerComplianceRecord,
  RunnerHeartbeatReport,
  RunnerRow,
} from '../types/runner.types';

/**
 * Runner reads. Every query is owner-scoped by `userId`; the session key is
 * never selected, so no runner listing can leak a credential.
 */
@Injectable()
export class RunnerRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Connected runners whose last heartbeat is at or after `freshSince`. */
  async listConnected(userId: string, freshSince: Date): Promise<RunnerRow[]> {
    return this.runners()
      .select(...RUNNER_COLUMNS)
      .where({ userId, status: AgentSessionStatus.CONNECTED })
      .where((session) => session.lastHeartbeatAt.gte(freshSince))
      .orderBy((session) => session.lastHeartbeatAt.desc())
      .limit(RUNNER_LIST_LIMIT)
      .all();
  }

  async findOwned(id: string, userId: string): Promise<RunnerRow | null> {
    return this.runners()
      .where({ id, userId })
      .select(...RUNNER_COLUMNS)
      .first();
  }

  async findById(id: string): Promise<RunnerRow | null> {
    return this.runners()
      .where({ id })
      .select(...RUNNER_COLUMNS)
      .first();
  }

  /**
   * A heartbeat revives an EXPIRED runner; a DISCONNECTED (revoked) one stays
   * down. The self-reported version and platform ride the same write, so a
   * refused heartbeat records nothing (F100).
   */
  async touchHeartbeat(
    id: string,
    report: RunnerHeartbeatReport,
    compliance?: RunnerComplianceRecord,
  ): Promise<number> {
    const result = await this.prisma.orm.public.AgentSession.where({ id })
      .where((session) =>
        session.status.in([AgentSessionStatus.CONNECTED, AgentSessionStatus.EXPIRED]),
      )
      .updateAndCount({
        status: AgentSessionStatus.CONNECTED,
        lastHeartbeatAt: new Date(),
        disconnectedAt: null,
        ...(report.agentVersion === undefined ? {} : { agentVersion: report.agentVersion }),
        ...(report.platform === undefined ? {} : { platform: report.platform }),
        ...this.complianceData(compliance),
      });
    return result;
  }

  /**
   * F100 enforce mode: a refused report still records what was said and why it
   * was refused, but never revives the runner or moves its heartbeat, so a
   * non-compliant runner goes stale and receives nothing.
   */
  async recordRefusal(
    id: string,
    report: RunnerHeartbeatReport,
    compliance: RunnerComplianceRecord,
  ): Promise<void> {
    await this.prisma.orm.public.AgentSession.where({ id })
      .where((session) =>
        session.status.in([AgentSessionStatus.CONNECTED, AgentSessionStatus.EXPIRED]),
      )
      .updateAndCount({
        ...(report.agentVersion === undefined ? {} : { agentVersion: report.agentVersion }),
        ...(report.platform === undefined ? {} : { platform: report.platform }),
        ...this.complianceData(compliance),
      });
  }

  /** Persists a verdict on a session; used right after a runner registers. */
  async recordCompliance(id: string, compliance: RunnerComplianceRecord): Promise<void> {
    requireRow(
      await this.prisma.orm.public.AgentSession.where({ id }).updateFirst(
        this.complianceData(compliance),
      ),
      'AgentSession',
    );
  }

  /** Sessions whose metadata carries the runner marker, without the session key. */
  private runners(): PrismaModels['AgentSession'] {
    return this.prisma.orm.public.AgentSession.where((session, { fns }) =>
      fns.raw`${session.metadata} ->> 'kind' = ${RUNNER_METADATA_KIND}`.returns('pg/bool@1'),
    );
  }

  private complianceData(compliance: RunnerComplianceRecord | undefined): {
    runnerCompliance?: string | null;
    runnerComplianceReason?: string | null;
  } {
    return compliance === undefined
      ? {}
      : { runnerCompliance: compliance.status, runnerComplianceReason: compliance.reason };
  }

  async disconnect(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.AgentSession.where({ id }).updateFirst({
        status: AgentSessionStatus.DISCONNECTED,
        disconnectedAt: new Date(),
      }),
      'AgentSession',
    );
  }
}
