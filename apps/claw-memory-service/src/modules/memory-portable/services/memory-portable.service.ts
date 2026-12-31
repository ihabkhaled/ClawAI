import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { MemoryRecord } from '../../../infrastructure/database/prisma/visible-columns.types';
import { BusinessException } from '../../../common/errors';
import { maskSecrets } from '../../../common/utilities/mask-secrets.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { MemoryService } from '../../memory/services/memory.service';
import { MemoryRepository } from '../../memory/repositories/memory.repository';
import {
  MEMORY_EXPORT_REDACTED_MARKER,
  MEMORY_IMPORT_MAX_LINES,
  MEMORY_IMPORT_STOP_CODES,
  MEMORY_IMPORT_TIME_BUDGET_MS,
  MemoryImportReason,
} from '../constants/memory-portable.constants';
import { type ImportMemoryRowDto, importMemoryRowSchema } from '../dto/import-memories.dto';
import type { ImportResult, ImportRow } from '../types/memory-portable.types';
import { splitImportLines } from '../utilities/split-import-lines.utility';

export type { ImportResult, ImportRow };

@Injectable()
export class MemoryPortableService {
  private readonly logger = new Logger(MemoryPortableService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly memoryService: MemoryService,
    private readonly memoryRepository: MemoryRepository,
  ) {}

  async exportNdjson(userId: string): Promise<string> {
    const memories = await this.prisma.orm.public.MemoryRecord.where({ userId })
      .orderBy((record) => record.createdAt.asc())
      .limit(10_000)
      .all();
    return memories.map((m) => JSON.stringify(this.serialise(m))).join('\n');
  }

  async importNdjson(userId: string, body: string): Promise<ImportResult> {
    const result: ImportResult = {
      inserted: 0,
      skipped: 0,
      failed: 0,
      stoppedReason: null,
      errors: [],
    };
    const lines = this.linesOrRefuse(body);
    const startedAt = Date.now();
    // Once set, every later line is reported with this one reason and never parsed or created.
    let notAttemptedReason: string | null = null;
    for (const [i, line] of lines.entries()) {
      if (notAttemptedReason === null && Date.now() - startedAt >= MEMORY_IMPORT_TIME_BUDGET_MS) {
        notAttemptedReason = MemoryImportReason.TIME_BUDGET;
        result.stoppedReason = MemoryImportReason.TIME_BUDGET;
      }
      const row = notAttemptedReason ?? this.parseRow(line);
      if (typeof row === 'string') {
        this.skip(result, i, row);
        continue;
      }
      const planCode = await this.createRow(userId, row, i, result);
      if (planCode !== null) {
        // The row that hit the plan keeps its own code; the lines after it are only "not attempted".
        result.stoppedReason = planCode;
        notAttemptedReason = MemoryImportReason.NOT_ATTEMPTED_PLAN_LIMIT;
      }
    }
    this.logger.log(
      `importNdjson: userId=${userId} inserted=${String(result.inserted)} skipped=${String(result.skipped)} failed=${String(result.failed)}`,
    );
    return result;
  }

  private skip(result: ImportResult, index: number, reason: string): void {
    result.skipped += 1;
    result.errors.push({ index, reason });
  }

  /** Creates one parsed row and records its outcome; returns the plan code when the plan refused it. */
  private async createRow(
    userId: string,
    row: ImportMemoryRowDto,
    index: number,
    result: ImportResult,
  ): Promise<string | null> {
    try {
      // A retry of a file (or a repeated line) must not store the same memory twice. A row the
      // classifier masks is stored masked, so both the text as sent and its masked form are matched.
      const forms = new Set([row.content, maskSecrets(row.content).masked]);
      if (await this.memoryRepository.existsByExactContent(userId, ...forms)) {
        this.skip(result, index, MemoryImportReason.DUPLICATE);
        return null;
      }
      await this.memoryService.createMemory(userId, row);
      result.inserted += 1;
      return null;
    } catch (error) {
      if (error instanceof BusinessException && MEMORY_IMPORT_STOP_CODES.includes(error.code)) {
        this.skip(result, index, error.code);
        return error.code;
      }
      // Any other failure may carry a database or driver message that quotes the row:
      // only a fixed reason is returned.
      result.failed += 1;
      this.skip(result, index, MemoryImportReason.CREATE_FAILED);
      this.logger.warn(
        `importNdjson: row ${String(index)} failed: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      return null;
    }
  }

  private serialise(memory: MemoryRecord): Record<string, unknown> {
    return {
      type: memory.type,
      content: memory.sensitivity === 'REDACTED' ? MEMORY_EXPORT_REDACTED_MARKER : memory.content,
      scope: memory.scope,
      scopeRef: memory.scopeRef,
      tags: memory.tags,
      category: memory.category,
      priority: memory.priority,
      sensitivity: memory.sensitivity,
      pinned: memory.pinned,
      source: memory.source,
      createdAt: memory.createdAt.toISOString(),
    };
  }

  private linesOrRefuse(body: string): string[] {
    const lines = splitImportLines(body, MEMORY_IMPORT_MAX_LINES);
    if (lines === null) {
      throw new BadRequestException({
        message: 'Validation failed',
        errors: {
          ndjson: [
            `At most ${String(MEMORY_IMPORT_MAX_LINES)} lines per import; split the file and import it in parts`,
          ],
        },
      });
    }
    return lines;
  }

  /** The create-memory input for one line, or the `errors[].reason` that refuses it. */
  private parseRow(line: string): ImportMemoryRowDto | string {
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      return MemoryImportReason.INVALID_JSON;
    }
    const parsed = importMemoryRowSchema.safeParse(json);
    if (parsed.success) {
      // The export writes this placeholder for a masked secret: it is not a memory.
      return parsed.data.content.trim() === MEMORY_EXPORT_REDACTED_MARKER
        ? MemoryImportReason.REDACTED
        : parsed.data;
    }
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === 'type') return MemoryImportReason.INVALID_TYPE;
    if (issue?.path[0] === 'content') {
      return issue.code === 'too_big'
        ? MemoryImportReason.CONTENT_TOO_LONG
        : MemoryImportReason.MISSING_CONTENT;
    }
    return MemoryImportReason.INVALID_ROW;
  }
}
