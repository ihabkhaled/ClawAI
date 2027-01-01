import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  AiActionPolicyMutableFields,
  AiActionPolicyWriteInput,
} from '../types/ai-action-policy.types';
import type { AiActionPolicy } from '../../../generated/prisma';

@Injectable()
export class AiActionPolicyRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findActive(): Promise<AiActionPolicy[]> {
    return this.prisma.orm.public.AiActionPolicy.where({ isActive: true })
      .orderBy((policy) => policy.priority.desc())
      .all();
  }

  async findById(id: string): Promise<AiActionPolicy | null> {
    return this.prisma.orm.public.AiActionPolicy.where({ id }).first();
  }

  async findByName(name: string): Promise<AiActionPolicy | null> {
    return this.prisma.orm.public.AiActionPolicy.where({ name }).first();
  }

  async listAll(): Promise<AiActionPolicy[]> {
    return this.prisma.orm.public.AiActionPolicy.orderBy([
      (policy) => policy.priority.desc(),
      (policy) => policy.name.asc(),
    ]).all();
  }

  async create(data: AiActionPolicyWriteInput): Promise<AiActionPolicy> {
    return this.prisma.orm.public.AiActionPolicy.create(data);
  }

  async update(id: string, data: Partial<AiActionPolicyMutableFields>): Promise<AiActionPolicy> {
    return this.prisma.orm.public.AiActionPolicy.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'AiActionPolicy'));
  }

  async deleteById(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.AiActionPolicy.where({ id }).deleteFirst(),
      'AiActionPolicy',
    );
  }

  async upsertSystemDefault(
    name: string,
    data: AiActionPolicyMutableFields,
  ): Promise<AiActionPolicy> {
    return this.prisma.orm.public.AiActionPolicy.upsert({
      create: { ...data, name },
      update: data,
      conflictOn: ['name'],
    });
  }
}
