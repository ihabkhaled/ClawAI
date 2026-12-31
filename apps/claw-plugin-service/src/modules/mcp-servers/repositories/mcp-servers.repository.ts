import { Injectable } from '@nestjs/common';

import { toJsonValue } from '../../../common/utilities/to-json-value.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  SERVER_COLUMNS,
  SERVER_CREDENTIAL_COLUMNS,
  SERVER_TOOL_COLUMNS,
} from '../constants/server-query.constants';
import {
  type CreateServerInput,
  type CreateServerOutcome,
  type ServerRecord,
  type SnapshotWrite,
  type ToolUpdate,
} from '../types/mcp-server.types';
import { mapServerRow } from '../utilities/map-server-row.utility';

/** Every query is scoped by the owner id from the JWT; another user's server is indistinguishable from none. */
@Injectable()
export class McpServersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findOwned(id: string, userId: string): Promise<ServerRecord | null> {
    const row = await this.prisma.orm.public.McpServer.where({ id, ownerUserId: userId })
      .select(...SERVER_COLUMNS)
      .include('credential', (credential) => credential.select(...SERVER_CREDENTIAL_COLUMNS))
      .include('tools', (tools) =>
        tools.select(...SERVER_TOOL_COLUMNS).orderBy((tool) => tool.localName.asc()),
      )
      .first();
    return row === null ? null : mapServerRow(row);
  }

  async countOwned(userId: string): Promise<number> {
    return this.prisma.orm.public.McpServer.where({ ownerUserId: userId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async findAllOwned(userId: string, limit: number): Promise<ServerRecord[]> {
    const rows = await this.prisma.orm.public.McpServer.where({ ownerUserId: userId })
      .select(...SERVER_COLUMNS)
      .include('credential', (credential) => credential.select(...SERVER_CREDENTIAL_COLUMNS))
      .include('tools', (tools) =>
        tools.select(...SERVER_TOOL_COLUMNS).orderBy((tool) => tool.localName.asc()),
      )
      .orderBy([(server) => server.createdAt.desc(), (server) => server.id.asc()])
      .limit(limit)
      .all();
    return rows.map(mapServerRow);
  }

  /**
   * Creates the server (tools and credential with it) unless the user has it already or is at the
   * plan cap. The count and the insert share one transaction behind a per-user advisory lock, so two
   * parallel registrations cannot both slip under the cap.
   */
  async createWithinCap(
    input: CreateServerInput,
    cap: number | null,
  ): Promise<CreateServerOutcome> {
    return this.prisma.transaction(async (tx) => {
      const lockKey = `mcp:${input.ownerUserId}`;
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`.affectedCount().build(),
      );
      const duplicate = await tx.orm.public.McpServer.where({
        ownerUserId: input.ownerUserId,
        url: input.url,
      })
        .select('id')
        .first();
      if (duplicate !== null) return { kind: 'DUPLICATE' } as const;
      const current = (
        await tx.orm.public.McpServer.where({ ownerUserId: input.ownerUserId }).aggregate(
          (agg) => ({ total: agg.count() }),
        )
      ).total;
      if (cap !== null && current >= cap) return { kind: 'LIMIT', current } as const;
      await tx.orm.public.McpServer.create({
        id: input.id,
        ownerUserId: input.ownerUserId,
        slug: input.slug,
        name: input.name,
        url: input.url,
        urlHost: input.urlHost,
        authKind: input.authKind,
        status: input.status,
        serverInfo: input.serverInfo === null ? null : toJsonValue(input.serverInfo),
        toolsHash: input.toolsHash,
        oauthConfig: input.oauthConfig === undefined ? null : toJsonValue(input.oauthConfig),
        lastCheckedAt: new Date(),
      });
      if (input.tools.length > 0) {
        await tx.orm.public.McpServerTool.createAndCount(
          input.tools.map((tool) => ({
            serverId: input.id,
            name: tool.name,
            localName: tool.localName,
            description: tool.description,
            inputSchema: toJsonValue(tool.inputSchema),
            schemaHash: tool.schemaHash,
          })),
        );
      }
      if (input.credential !== undefined) {
        await tx.orm.public.McpServerCredential.create({
          userId: input.ownerUserId,
          serverId: input.id,
          ...input.credential,
        });
      }
      return { kind: 'CREATED' } as const;
    });
  }

  async updateOwned(
    id: string,
    userId: string,
    data: { name?: string; status?: ServerRecord['status'] },
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.McpServer.where({
      id,
      ownerUserId: userId,
    }).updateAndCount(data);
    return result > 0;
  }

  async updateTool(
    serverId: string,
    userId: string,
    localName: string,
    data: ToolUpdate,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.McpServerTool.where({ serverId, localName })
      .where((tool) => tool.server.some({ ownerUserId: userId }))
      .updateAndCount(data);
    return result > 0;
  }

  /** Replaces the whole tool snapshot in one transaction. False when the server is not the user's. */
  async replaceSnapshot(serverId: string, userId: string, write: SnapshotWrite): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const updated = await tx.orm.public.McpServer.where({
        id: serverId,
        ownerUserId: userId,
      }).updateAndCount({
        toolsHash: write.toolsHash,
        status: write.status,
        lastCheckedAt: new Date(),
        lastErrorCode: null,
        ...(write.serverInfo === null ? {} : { serverInfo: toJsonValue(write.serverInfo) }),
      });
      if (updated === 0) return false;
      await tx.orm.public.McpServerTool.where({ serverId }).deleteAndCount();
      await tx.orm.public.McpServerTool.createAndCount(
        write.tools.map((tool) => ({
          serverId,
          name: tool.name,
          localName: tool.localName,
          description: tool.description,
          inputSchema: toJsonValue(tool.inputSchema),
          schemaHash: tool.schemaHash,
          riskLevel: tool.riskLevel,
          enabled: tool.enabled,
          consentGranted: tool.consentGranted,
        })),
      );
      return true;
    });
  }

  async deleteOwned(id: string, userId: string): Promise<boolean> {
    const result = await this.prisma.orm.public.McpServer.where({
      id,
      ownerUserId: userId,
    }).deleteAndCount();
    return result > 0;
  }

  /** The server answered: the breaker closes and the failure streak resets. */
  async recordSuccess(serverId: string): Promise<void> {
    await this.prisma.orm.public.McpServer.where({ id: serverId }).updateAndCount({
      failureCount: 0,
      breakerOpenedAt: null,
      lastErrorCode: null,
      lastCheckedAt: new Date(),
    });
  }

  /**
   * One more failure in a row. At the threshold the breaker (re)opens at now, in the same statement
   * as the increment, so two parallel failures cannot both miss it.
   */
  async recordFailure(serverId: string, errorCode: string, threshold: number): Promise<void> {
    await this.prisma.execute(
      this.prisma.raw.sql`
      UPDATE mcp_servers
      SET failure_count = failure_count + 1,
          last_error_code = ${errorCode},
          last_checked_at = now(),
          breaker_opened_at = CASE WHEN failure_count + 1 >= ${threshold} THEN now() ELSE breaker_opened_at END
      WHERE id = ${serverId}`
        .affectedCount()
        .build(),
    );
  }

  /** Takes the single half-open probe: only one caller sees the observed opening time unchanged. */
  async claimProbe(serverId: string, observedOpenedAt: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.McpServer.where({
      id: serverId,
      breakerOpenedAt: observedOpenedAt,
    }).updateAndCount({ breakerOpenedAt: new Date() });
    return result === 1;
  }

  async markChecked(serverId: string, userId: string, lastErrorCode: string | null): Promise<void> {
    await this.prisma.orm.public.McpServer.where({
      id: serverId,
      ownerUserId: userId,
    }).updateAndCount({ lastCheckedAt: new Date(), lastErrorCode });
  }
}
