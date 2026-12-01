import { Injectable } from '@nestjs/common';
import { TranscriptionPlatformCostRepository } from '../repositories/transcription-platform-cost.repository';
import { type TranscriptionCostReport } from '../types/transcription-cost-report.types';
import {
  buildTranscriptionCostReport,
  transcriptionCostWindowStart,
} from '../utilities/transcription-cost-report.utility';

/** What the platform paid for speech-to-text that no user was charged, for an admin. */
@Injectable()
export class TranscriptionCostReportService {
  constructor(private readonly ledger: TranscriptionPlatformCostRepository) {}

  async report(days: number): Promise<TranscriptionCostReport> {
    const since = transcriptionCostWindowStart(days, new Date());
    return buildTranscriptionCostReport(await this.ledger.summarizeSince(since), days, since);
  }
}
