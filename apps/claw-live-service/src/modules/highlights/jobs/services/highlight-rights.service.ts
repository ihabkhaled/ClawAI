import { Injectable } from '@nestjs/common';

import { sha256Hex } from '../../../../common/utilities/hash.utility';
import { HIGHLIGHT_RIGHTS_VERSION } from '../../contracts/constants/highlight-policy.constants';
import type { RightsPort } from '../../contracts/ports/highlight-rights.port';
import { HighlightRightsRepository } from '../repositories/highlight-rights.repository';
import type { HighlightNewAttestation } from '../types/highlight-job-records.types';
import { highlightLocaleFromHeader } from '../utilities/highlight-text.utility';

/** What a user certified, for which source (hashed) and in which language. */
@Injectable()
export class HighlightRightsService implements RightsPort {
  constructor(private readonly repository: HighlightRightsRepository) {}

  hasAttestation(userId: string, jobId: string): Promise<boolean> {
    return this.repository.has(userId, jobId, HIGHLIGHT_RIGHTS_VERSION);
  }

  attestation(sourceIdentity: string, acceptLanguage: string | undefined): HighlightNewAttestation {
    return {
      version: HIGHLIGHT_RIGHTS_VERSION,
      sourceHash: sha256Hex(sourceIdentity),
      locale: highlightLocaleFromHeader(acceptLanguage),
    };
  }

  /** Records a later attestation once; a repeat finds the first and writes nothing. */
  async recordOnce(
    userId: string,
    jobId: string,
    attestation: HighlightNewAttestation,
  ): Promise<void> {
    if (await this.hasAttestation(userId, jobId)) return;
    await this.repository.record(userId, jobId, attestation);
  }
}
