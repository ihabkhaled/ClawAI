import { Injectable } from '@nestjs/common';

import { HostRuleKind } from '../../../common/enums/host-rule-kind.enum';
import { HostRuleMatch } from '../../../common/enums/host-rule-match.enum';
import { type PluginHostRule } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { HOST_RULES_MAX } from '../constants/host-rules.constants';
import { type HostRuleRecord, type NewHostRule } from '../types/host-rules.types';

@Injectable()
export class HostRulesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<HostRuleRecord[]> {
    const rows = await this.prisma.orm.public.PluginHostRule.orderBy([
      (rule) => rule.match.asc(),
      (rule) => rule.kind.asc(),
      (rule) => rule.pattern.asc(),
    ])
      .limit(HOST_RULES_MAX)
      .all();
    return rows.map((row) => this.toRecord(row));
  }

  count(): Promise<number> {
    return this.prisma.orm.public.PluginHostRule.aggregate((agg) => ({ total: agg.count() })).then(
      ({ total }) => total,
    );
  }

  /** Null when the same rule already exists. */
  async create(rule: NewHostRule): Promise<HostRuleRecord | null> {
    const existing = await this.prisma.orm.public.PluginHostRule.where({
      kind: rule.kind,
      match: rule.match,
      pattern: rule.pattern,
    })
      .select('id')
      .first();
    return existing !== null
      ? null
      : this.toRecord(await this.prisma.orm.public.PluginHostRule.create(rule));
  }

  async delete(id: string): Promise<HostRuleRecord | null> {
    const row = await this.prisma.orm.public.PluginHostRule.where({ id }).first();
    if (row === null) return null;
    await this.prisma.orm.public.PluginHostRule.where({ id }).deleteAndCount();
    return this.toRecord(row);
  }

  private toRecord(row: PluginHostRule): HostRuleRecord {
    return {
      id: row.id,
      kind: HostRuleKind[row.kind],
      match: HostRuleMatch[row.match],
      pattern: row.pattern,
      note: row.note,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
    };
  }
}
