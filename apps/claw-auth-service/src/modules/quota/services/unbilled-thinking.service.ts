import { Injectable } from '@nestjs/common';

import { type UnbilledThinkingDto } from '../dto/quota.dto';
import { UnbilledThinkingRepository } from '../repositories/unbilled-thinking.repository';

/** Keeps hidden thinking tokens on record without billing them (ADR-267). */
@Injectable()
export class UnbilledThinkingService {
  constructor(private readonly records: UnbilledThinkingRepository) {}

  async record(dto: UnbilledThinkingDto): Promise<void> {
    await this.records.create({
      ...dto,
      estimatedCostMicroUsd:
        dto.estimatedCostMicroUsd === null ? null : BigInt(dto.estimatedCostMicroUsd),
    });
  }
}
