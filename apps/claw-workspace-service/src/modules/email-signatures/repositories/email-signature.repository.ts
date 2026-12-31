import { not } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  UserEmailSignature,
  UserEmailSignatureCreateInput,
  UserEmailSignatureUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class EmailSignatureRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listForUser(userId: string): Promise<UserEmailSignature[]> {
    const rows = await this.prisma.orm.public.UserEmailSignature.where({ userId })
      .orderBy((signature) => signature.name.asc())
      .all();
    // Defaults first, names in order within each: a boolean column cannot be ordered by in the query.
    return rows.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  }

  async findById(id: string): Promise<UserEmailSignature | null> {
    return this.prisma.orm.public.UserEmailSignature.where({ id }).first();
  }

  async findDefaultForUser(userId: string): Promise<UserEmailSignature | null> {
    return this.prisma.orm.public.UserEmailSignature.where({ userId, isDefault: true }).first();
  }

  async findByName(userId: string, name: string): Promise<UserEmailSignature | null> {
    return this.prisma.orm.public.UserEmailSignature.where({ userId, name }).first();
  }

  async create(data: UserEmailSignatureCreateInput): Promise<UserEmailSignature> {
    return this.prisma.orm.public.UserEmailSignature.create(data);
  }

  async update(id: string, data: UserEmailSignatureUpdateInput): Promise<UserEmailSignature> {
    return this.prisma.orm.public.UserEmailSignature.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'UserEmailSignature'));
  }

  async deleteById(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.UserEmailSignature.where({ id }).deleteFirst(),
      'UserEmailSignature',
    );
  }

  // Used by setDefault: flip every other row off for this user.
  async clearDefaultsForUser(userId: string, excludeId: string): Promise<void> {
    await this.prisma.orm.public.UserEmailSignature.where({ userId, isDefault: true })
      .where((signature) => not(signature.id.eq(excludeId)))
      .updateAndCount({ isDefault: false });
  }
}
