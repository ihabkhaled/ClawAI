import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { type MemorySuggestion, MemorySuggestionStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  CreateSuggestionData,
  DecideSuggestionData,
  SuggestionFilters,
} from '../types/memory-suggestion.types';

@Injectable()
export class MemorySuggestionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateSuggestionData): Promise<MemorySuggestion> {
    return this.prisma.orm.public.MemorySuggestion.create({
      userId: data.userId,
      type: data.type,
      content: data.content,
      confidence: data.confidence,
      sensitivity: data.sensitivity,
      reason: data.reason ?? null,
      sourceThreadId: data.sourceThreadId ?? null,
      sourceMessageId: data.sourceMessageId ?? null,
      textOrigin: data.textOrigin ?? null,
    });
  }

  async findById(id: string): Promise<MemorySuggestion | null> {
    return this.prisma.orm.public.MemorySuggestion.where({ id }).first();
  }

  async findAll(
    filters: SuggestionFilters,
    page: number,
    limit: number,
  ): Promise<MemorySuggestion[]> {
    return this.matching(filters)
      .orderBy((suggestion) => suggestion.createdAt.desc())
      .offset((page - 1) * limit)
      .limit(limit)
      .all();
  }

  async countAll(filters: SuggestionFilters): Promise<number> {
    const { total } = await this.matching(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  async findByIds(ids: string[]): Promise<MemorySuggestion[]> {
    return ids.length === 0
      ? []
      : this.prisma.orm.public.MemorySuggestion.where((suggestion) => suggestion.id.in(ids)).all();
  }

  async decide(id: string, data: DecideSuggestionData): Promise<MemorySuggestion> {
    return this.prisma.orm.public.MemorySuggestion.where({ id })
      .updateFirst({
        status: data.status,
        decidedAt: new Date(),
        decidedBy: data.decidedBy,
        resultingMemoryId: data.resultingMemoryId ?? null,
      })
      .then((row) => requireRow(row, 'MemorySuggestion'));
  }

  async expireOlderThan(date: Date): Promise<number> {
    const result = await this.prisma.orm.public.MemorySuggestion.where({
      status: MemorySuggestionStatus.PENDING,
    })
      .where((suggestion) => suggestion.createdAt.lt(date))
      .updateAndCount({
        status: MemorySuggestionStatus.EXPIRED,
        decidedAt: new Date(),
        decidedBy: 'system',
      });
    return result;
  }

  private matching(filters: SuggestionFilters): PrismaService['orm']['public']['MemorySuggestion'] {
    const { status } = filters;
    return this.prisma.orm.public.MemorySuggestion.where({ userId: filters.userId }).with(
      optionalFilters({ status }),
    );
  }
}
