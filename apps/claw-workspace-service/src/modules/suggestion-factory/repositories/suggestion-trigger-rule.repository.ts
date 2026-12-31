import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  CreateTriggerRuleInput,
  UpdateTriggerRuleInput,
} from '../types/suggestion-factory.types';
import type { SuggestionTriggerRule } from '../../../generated/prisma';

@Injectable()
export class SuggestionTriggerRuleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findActiveByEvent(eventType: string): Promise<SuggestionTriggerRule[]> {
    return this.prisma.orm.public.SuggestionTriggerRule.where({ isActive: true, eventType })
      .orderBy((rule) => rule.priority.desc())
      .all();
  }

  async findByName(name: string): Promise<SuggestionTriggerRule | null> {
    return this.prisma.orm.public.SuggestionTriggerRule.where({ name }).first();
  }

  async findById(id: string): Promise<SuggestionTriggerRule | null> {
    return this.prisma.orm.public.SuggestionTriggerRule.where({ id }).first();
  }

  async listAll(): Promise<SuggestionTriggerRule[]> {
    return this.prisma.orm.public.SuggestionTriggerRule.orderBy([
      (rule) => rule.priority.desc(),
      (rule) => rule.name.asc(),
    ]).all();
  }

  async upsertSystemDefault(
    input: CreateTriggerRuleInput & { isSystemDefault: true },
  ): Promise<SuggestionTriggerRule> {
    return this.prisma.orm.public.SuggestionTriggerRule.upsert({
      create: {
        name: input.name,
        description: input.description ?? null,
        eventType: input.eventType,
        providerRegex: input.providerRegex,
        contentRegex: input.contentRegex,
        actionKindToSuggest: input.actionKindToSuggest,
        isActive: input.isActive,
        priority: input.priority,
        isSystemDefault: true,
      },
      update: {
        description: input.description ?? null,
        eventType: input.eventType,
        providerRegex: input.providerRegex,
        contentRegex: input.contentRegex,
        actionKindToSuggest: input.actionKindToSuggest,
        isActive: input.isActive,
        priority: input.priority,
      },
      conflictOn: ['name'],
    });
  }

  async createCustom(
    input: CreateTriggerRuleInput,
    createdBy: string,
  ): Promise<SuggestionTriggerRule> {
    return this.prisma.orm.public.SuggestionTriggerRule.create({
      name: input.name,
      description: input.description ?? null,
      eventType: input.eventType,
      providerRegex: input.providerRegex,
      contentRegex: input.contentRegex,
      actionKindToSuggest: input.actionKindToSuggest,
      isActive: input.isActive,
      priority: input.priority,
      isSystemDefault: false,
      createdBy,
      perRuleBudgetPerHour: input.perRuleBudgetPerHour ?? null,
    });
  }

  async update(id: string, input: UpdateTriggerRuleInput): Promise<SuggestionTriggerRule> {
    return this.prisma.orm.public.SuggestionTriggerRule.where({ id })
      .updateFirst({
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.eventType !== undefined ? { eventType: input.eventType } : {}),
        ...(input.providerRegex !== undefined ? { providerRegex: input.providerRegex } : {}),
        ...(input.contentRegex !== undefined ? { contentRegex: input.contentRegex } : {}),
        ...(input.actionKindToSuggest !== undefined
          ? { actionKindToSuggest: input.actionKindToSuggest }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.perRuleBudgetPerHour !== undefined
          ? { perRuleBudgetPerHour: input.perRuleBudgetPerHour }
          : {}),
      })
      .then((row) => requireRow(row, 'SuggestionTriggerRule'));
  }

  async deleteById(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.SuggestionTriggerRule.where({ id }).deleteFirst(),
      'SuggestionTriggerRule',
    );
  }
}
