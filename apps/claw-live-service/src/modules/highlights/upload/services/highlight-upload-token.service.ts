import {
  HighlightErrorCode,
  type HighlightProbeResponse,
  HighlightYoutubeAvailability,
} from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import type { LivePlatform } from '../../../../generated/prisma';
import {
  HIGHLIGHT_UPLOAD_ADDRESS_PREFIX,
  HIGHLIGHT_UPLOAD_PLATFORM_LABEL,
  HIGHLIGHT_UPLOAD_PLATFORM_PLACEHOLDER,
} from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_PROBE_TOKEN_TTL_MS } from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_PUBLICATION_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import type { HighlightProbeClaims } from '../../contracts/types/highlight-media.types';
import {
  highlightProbeTokenKey,
  signHighlightProbeToken,
} from '../../media/utilities/highlight-probe-token.utility';
import type { HighlightUploadRow } from '../types/highlight-upload.types';

/**
 * The probe-token equivalent of a checked upload (ADR-254): the same signed token a link check
 * returns, bound to the user, the upload id, the file's size and length, valid for 10 minutes. The
 * estimate, the rights and the job read it through the unchanged probe port. The title is null: a
 * file name is never read.
 */
@Injectable()
export class HighlightUploadTokenService {
  private readonly logger = new Logger(HighlightUploadTokenService.name);

  constructor(
    @Optional()
    @Inject(HIGHLIGHT_PUBLICATION_PORT)
    private readonly publications?: PublicationPort,
  ) {}

  /** The answer of a link check for this READY upload, with a fresh token. */
  async sourceFor(userId: string, row: HighlightUploadRow): Promise<HighlightProbeResponse> {
    // Never a token for a file the isolated check did not clear: `scannedAt` is set by a clean scan only.
    if (row.sha256 === null || row.durationMs === null || row.scannedAt === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    const address = `${HIGHLIGHT_UPLOAD_ADDRESS_PREFIX}${row.id}`;
    const claims: HighlightProbeClaims = {
      userId,
      sourceUrl: address,
      platform: HIGHLIGHT_UPLOAD_PLATFORM_PLACEHOLDER as LivePlatform,
      watchUrl: address,
      sourceIdentity: row.sha256,
      durationMs: row.durationMs,
      title: null,
      expiresAt: new Date(Date.now() + HIGHLIGHT_PROBE_TOKEN_TTL_MS),
      upload: { uploadId: row.id, sizeBytes: Number(row.sizeBytes) },
    };
    const probeToken = signHighlightProbeToken(
      claims,
      highlightProbeTokenKey(AppConfig.jwtSecret()),
    );
    if (probeToken === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    return {
      probeToken,
      expiresAt: claims.expiresAt.toISOString(),
      platform: HIGHLIGHT_UPLOAD_PLATFORM_LABEL,
      watchUrl: '',
      title: null,
      durationMs: row.durationMs,
      width: row.width,
      height: row.height,
      youtubeUpload: await this.youtubeAvailability(userId),
    };
  }

  /** The user's own file may go to their YouTube, like any non-YouTube source. */
  private async youtubeAvailability(userId: string): Promise<HighlightYoutubeAvailability> {
    try {
      const answer = await this.publications?.availability({
        userId,
        sourcePlatform: HIGHLIGHT_UPLOAD_PLATFORM_PLACEHOLDER as LivePlatform,
      });
      return answer ?? HighlightYoutubeAvailability.NOT_CONFIGURED;
    } catch {
      this.logger.warn('YouTube availability could not be read');
      return HighlightYoutubeAvailability.NOT_CONFIGURED;
    }
  }
}
