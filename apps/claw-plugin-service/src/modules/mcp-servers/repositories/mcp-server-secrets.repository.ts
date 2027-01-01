import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type SealedCredentialRecord,
  type SealedServerCredential,
} from '../types/mcp-server.types';

/** The write-only credential of a user server. The ciphertext leaves only through findSealed, for the call path. */
@Injectable()
export class McpServerSecretsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Stores (or replaces) the sealed secret of a server the caller has already proven they own. */
  async save(userId: string, serverId: string, credential: SealedServerCredential): Promise<Date> {
    const row = await this.prisma.orm.public.McpServerCredential.select('updatedAt').upsert({
      create: { userId, serverId, ...credential },
      update: credential,
      conflictOn: ['serverId'],
    });
    return row.updatedAt;
  }

  async delete(userId: string, serverId: string): Promise<boolean> {
    const result = await this.prisma.orm.public.McpServerCredential.where({
      serverId,
      userId,
    }).deleteAndCount();
    return result > 0;
  }

  async findSealed(userId: string, serverId: string): Promise<SealedCredentialRecord | null> {
    const row = await this.prisma.orm.public.McpServerCredential.where({ serverId, userId })
      .select('kind', 'headerName', 'ciphertext')
      .first();
    return row === null
      ? null
      : { kind: AuthKind[row.kind], headerName: row.headerName, ciphertext: row.ciphertext };
  }
}
