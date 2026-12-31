import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type InstallConsentRecord,
  type InstallCredentialRecord,
  type SaveCredentialInput,
} from '../types/install.types';

/** Credentials and tool consents: both are keyed by an install the caller has already proven they own. */
@Injectable()
export class InstallSecretsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Stores (or replaces) the sealed secret. The row never leaves this repository with the ciphertext. */
  async saveCredential(input: SaveCredentialInput): Promise<InstallCredentialRecord> {
    const data = {
      kind: input.kind,
      headerName: input.headerName,
      ciphertext: input.ciphertext,
      keyVersion: input.keyVersion,
    };
    const row = await this.prisma.orm.public.PluginCredential.select('kind', 'updatedAt').upsert({
      create: { ...data, userId: input.userId, installId: input.installId },
      update: data,
      conflictOn: ['installId'],
    });
    return { kind: AuthKind[row.kind], updatedAt: row.updatedAt };
  }

  async deleteCredential(installId: string, userId: string): Promise<boolean> {
    const result = await this.prisma.orm.public.PluginCredential.where({
      installId,
      userId,
    }).deleteAndCount();
    return result > 0;
  }

  async saveConsent(
    installId: string,
    toolName: string,
    level: RiskLevel,
  ): Promise<InstallConsentRecord> {
    const grantedAt = new Date();
    const row = await this.prisma.orm.public.PluginToolConsent.select(
      'toolName',
      'level',
      'grantedAt',
    ).upsert({
      create: { installId, toolName, level, grantedAt },
      update: { level, grantedAt },
      conflictOn: ['installId', 'toolName'],
    });
    return { toolName: row.toolName, level: RiskLevel[row.level], grantedAt: row.grantedAt };
  }

  /**
   * Withdraws a standing "always allow": the stored grant, the tool's ALWAYS permission row AND its "allow
   * for this chat" grants, in one transaction, because any one alone keeps the tool running unasked. A NEVER
   * or ASK rule stays.
   */
  async deleteConsent(installId: string, toolName: string): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      const result = await tx.orm.public.PluginToolConsent.where({
        installId,
        toolName,
      }).deleteAndCount();
      const rules = await tx.orm.public.PluginToolPermission.where({
        installId,
        toolName,
        permission: 'ALWAYS',
      }).deleteAndCount();
      // A chat grant (`targetKey` is the install id) would keep a write running unasked for up to 24 h.
      const chat = await tx.orm.public.PluginChatConsent.where({
        targetKey: installId,
        toolName,
      }).deleteAndCount();
      return result > 0 || rules > 0 || chat > 0;
    });
  }
}
