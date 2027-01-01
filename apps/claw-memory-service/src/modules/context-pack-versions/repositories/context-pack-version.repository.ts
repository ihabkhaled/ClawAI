import { Injectable } from '@nestjs/common';
import { type ContextPackVersion } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { toPrismaJsonInput } from '../../../common/utilities/prisma-json.utility';
import { columnsWithout } from '../../../infrastructure/database/prisma/columns-without.utility';
import type { VersionPayload } from '../types/context-pack-version.types';

@Injectable()
export class ContextPackVersionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async snapshot(
    contextPackId: string,
    version: number,
    payload: VersionPayload,
    changedBy: string,
    summary: string | null,
  ): Promise<ContextPackVersion> {
    return this.prisma.orm.public.ContextPackVersion.create({
      contextPackId,
      version,
      payloadJson: toPrismaJsonInput(payload),
      changedBy,
      summary,
    });
  }

  /** The version list: never the snapshots (a whole pack each); one version carries its own. */
  async listForPack(
    contextPackId: string,
    limit = 50,
  ): Promise<Omit<ContextPackVersion, 'payloadJson'>[]> {
    return this.prisma.orm.public.ContextPackVersion.where({ contextPackId })
      .select(
        ...columnsWithout<ContextPackVersion, 'payloadJson'>('ContextPackVersion', ['payloadJson']),
      )
      .orderBy((version) => version.version.desc())
      .limit(limit)
      .all();
  }

  async findByVersion(contextPackId: string, version: number): Promise<ContextPackVersion | null> {
    return this.prisma.orm.public.ContextPackVersion.where({ contextPackId, version }).first();
  }

  async prune(contextPackId: string, keep: number): Promise<number> {
    const all = await this.prisma.orm.public.ContextPackVersion.where({ contextPackId })
      .select('id', 'version')
      .orderBy((version) => version.version.desc())
      .all();
    const toDelete = all.slice(keep).map((v) => v.id);
    if (toDelete.length === 0) return 0;
    const result = await this.prisma.orm.public.ContextPackVersion.where((version) =>
      version.id.in(toDelete),
    ).deleteAndCount();
    return result;
  }
}
