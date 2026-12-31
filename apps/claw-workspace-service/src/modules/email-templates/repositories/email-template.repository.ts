import { not } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  UserEmailTemplate,
  UserEmailTemplateCreateInput,
  UserEmailTemplateUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class EmailTemplateRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listForUser(userId: string): Promise<UserEmailTemplate[]> {
    const rows = await this.prisma.orm.public.UserEmailTemplate.where({ userId })
      .orderBy((template) => template.name.asc())
      .all();
    // Defaults first, names in order within each: a boolean column cannot be ordered by in the query.
    return rows.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  }

  async findById(id: string): Promise<UserEmailTemplate | null> {
    return this.prisma.orm.public.UserEmailTemplate.where({ id }).first();
  }

  async findDefaultForUser(userId: string): Promise<UserEmailTemplate | null> {
    return this.prisma.orm.public.UserEmailTemplate.where({ userId, isDefault: true }).first();
  }

  async findByName(userId: string, name: string): Promise<UserEmailTemplate | null> {
    return this.prisma.orm.public.UserEmailTemplate.where({ userId, name }).first();
  }

  async create(data: UserEmailTemplateCreateInput): Promise<UserEmailTemplate> {
    return this.prisma.orm.public.UserEmailTemplate.create(data);
  }

  async update(id: string, data: UserEmailTemplateUpdateInput): Promise<UserEmailTemplate> {
    return this.prisma.orm.public.UserEmailTemplate.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'UserEmailTemplate'));
  }

  async deleteById(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.UserEmailTemplate.where({ id }).deleteFirst(),
      'UserEmailTemplate',
    );
  }

  // Used by setDefault: flip every other row off for this user.
  async clearDefaultsForUser(userId: string, excludeId: string): Promise<void> {
    await this.prisma.orm.public.UserEmailTemplate.where({ userId, isDefault: true })
      .where((template) => not(template.id.eq(excludeId)))
      .updateAndCount({ isDefault: false });
  }
}
