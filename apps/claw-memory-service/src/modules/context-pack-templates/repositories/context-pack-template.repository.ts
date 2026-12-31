import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { type ContextPackTemplate } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { toPrismaJsonInput } from '../../../common/utilities/prisma-json.utility';
import type { TemplatePayload } from '../types/context-pack-template.types';

@Injectable()
export class ContextPackTemplateRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(category?: string): Promise<ContextPackTemplate[]> {
    return (
      this.prisma.orm.public.ContextPackTemplate.with(optionalFilters({ category }))
        // A boolean has no order methods; the int codec only gives it `.desc()`, the SQL is the column.
        .orderBy([
          (template, { fns }) => fns.raw`${template.isSystem}`.returns('pg/int4@1').desc(),
          (template) => template.name.asc(),
        ])
        .all()
    );
  }

  async findById(id: string): Promise<ContextPackTemplate | null> {
    return this.prisma.orm.public.ContextPackTemplate.where({ id }).first();
  }

  async upsertSystem(
    name: string,
    description: string,
    category: string,
    payload: TemplatePayload,
  ): Promise<ContextPackTemplate> {
    const existing = await this.prisma.orm.public.ContextPackTemplate.where({
      name,
      isSystem: true,
    }).first();
    if (existing) {
      return this.prisma.orm.public.ContextPackTemplate.where({ id: existing.id })
        .updateFirst({
          description,
          category,
          payloadJson: toPrismaJsonInput(payload),
        })
        .then((row) => requireRow(row, 'ContextPackTemplate'));
    }
    return this.prisma.orm.public.ContextPackTemplate.create({
      name,
      description,
      category,
      isSystem: true,
      payloadJson: toPrismaJsonInput(payload),
    });
  }
}
