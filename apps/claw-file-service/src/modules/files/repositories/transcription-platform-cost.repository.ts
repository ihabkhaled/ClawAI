import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type TranscriptionPlatformCostRow } from '../types/transcribe-chunk.types';

/** `transcription_platform_costs`: append only, one row for one billed call. */
@Injectable()
export class TranscriptionPlatformCostRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(row: TranscriptionPlatformCostRow): Promise<void> {
    await this.prisma.transcriptionPlatformCost.create({ data: row, select: { id: true } });
  }
}
