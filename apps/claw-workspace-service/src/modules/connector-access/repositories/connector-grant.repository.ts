import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  WorkspaceConnectorAccessLevel,
  WorkspaceConnectorGrant,
  WorkspaceConnectorGrantCreateInput,
} from '../../../generated/prisma';

@Injectable()
export class ConnectorGrantRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findForUserConnector(
    userId: string,
    connectorId: string,
  ): Promise<WorkspaceConnectorGrant | null> {
    return this.prisma.orm.public.WorkspaceConnectorGrant.where({ connectorId, userId }).first();
  }

  async listForConnector(connectorId: string): Promise<WorkspaceConnectorGrant[]> {
    return this.prisma.orm.public.WorkspaceConnectorGrant.where({ connectorId })
      .orderBy((grant) => grant.createdAt.asc())
      .all();
  }

  async listForUser(userId: string): Promise<WorkspaceConnectorGrant[]> {
    return this.prisma.orm.public.WorkspaceConnectorGrant.where({ userId })
      .orderBy((grant) => grant.createdAt.desc())
      .all();
  }

  async upsert(
    connectorId: string,
    userId: string,
    grantedBy: string,
    accessLevel: WorkspaceConnectorAccessLevel,
  ): Promise<WorkspaceConnectorGrant> {
    const data: WorkspaceConnectorGrantCreateInput = {
      connectorId,
      userId,
      grantedBy,
      accessLevel,
    };
    return this.prisma.orm.public.WorkspaceConnectorGrant.upsert({
      create: data,
      update: { accessLevel, grantedBy },
      conflictOn: ['connectorId', 'userId'],
    });
  }

  async deleteOne(connectorId: string, userId: string): Promise<void> {
    await this.prisma.orm.public.WorkspaceConnectorGrant.where({
      connectorId,
      userId,
    }).deleteAndCount();
  }

  // Post-pack hardening — append-only snapshot written immediately before
  // deleteOne() removes the grant row, so revocation survives the hard
  // delete for forensic/compliance purposes.
  async recordRevocation(grant: WorkspaceConnectorGrant, revokedBy: string): Promise<void> {
    await this.prisma.orm.public.WorkspaceConnectorGrantAuditLog.create({
      connectorId: grant.connectorId,
      granteeUserId: grant.userId,
      accessLevel: grant.accessLevel,
      grantedBy: grant.grantedBy,
      grantedAt: grant.createdAt,
      revokedBy,
    });
  }
}
