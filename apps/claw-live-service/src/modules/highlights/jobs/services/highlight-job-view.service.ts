import { Injectable } from '@nestjs/common';
import {
  HighlightErrorCode,
  type HighlightJobDetail,
  type HighlightJobListResponse,
} from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import type { JobViewPort } from '../../contracts/ports/highlight-job-view.port';
import { HighlightJobRepository } from '../repositories/highlight-job.repository';
import type { HighlightListPosition } from '../types/highlight-job-records.types';
import type { HighlightJobListQuery } from '../types/highlight-job-requests.types';
import {
  decodeHighlightCursor,
  encodeHighlightCursor,
} from '../utilities/highlight-cursor.utility';
import {
  toHighlightJobDetail,
  toHighlightJobSummary,
} from '../utilities/highlight-job-view.utility';
import { HighlightRightsService } from './highlight-rights.service';
import { HighlightYoutubeStatusService } from './highlight-youtube-status.service';

/** The owner's own jobs. Reads stay available when the feature is off. */
@Injectable()
export class HighlightJobViewService implements JobViewPort {
  constructor(
    private readonly jobs: HighlightJobRepository,
    private readonly rights: HighlightRightsService,
    private readonly youtube: HighlightYoutubeStatusService,
  ) {}

  async list(userId: string, query: HighlightJobListQuery): Promise<HighlightJobListResponse> {
    const rows = await this.jobs.listOwned(userId, this.position(query.cursor), query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toHighlightJobSummary),
      nextCursor: rows.length > query.limit && last ? encodeHighlightCursor(last) : null,
    };
  }

  /** A foreign, deleted or unknown id is the same 404. */
  async detail(userId: string, jobId: string): Promise<HighlightJobDetail> {
    const detail = await this.snapshot(userId, jobId);
    if (detail === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    return detail;
  }

  async snapshot(userId: string, jobId: string): Promise<HighlightJobDetail | null> {
    const row = await this.jobs.findOwned(userId, jobId);
    if (row === null) return null;
    const [rightsAttested, youtubeUpload] = await Promise.all([
      this.rights.hasAttestation(userId, jobId),
      this.youtube.availability(userId, row.platform),
    ]);
    return toHighlightJobDetail(row, { rightsAttested, youtubeUpload });
  }

  private position(cursor: string | undefined): HighlightListPosition | null {
    if (cursor === undefined) return null;
    const position = decodeHighlightCursor(cursor);
    if (position === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    }
    return position;
  }
}
