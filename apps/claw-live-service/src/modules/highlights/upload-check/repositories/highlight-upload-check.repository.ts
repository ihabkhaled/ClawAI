import type { HighlightErrorCode } from '@claw/shared-types';
import { param } from '@prisma/orm-postgres/runtime';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type {
  HighlightUploadClaim,
  HighlightUploadPassed,
} from '../types/highlight-upload-check.types';

/**
 * The check columns of `highlight_uploads`, as the isolated worker reads and writes them with its restricted
 * role (`gateway/constants/highlight-worker-grants.constants.ts` lists exactly these columns, and a trigger
 * limits the status moves to VALIDATING to READY or REJECTED). Every write names the claim's generation and
 * owner and needs the row to still be VALIDATING, so a cancelled upload, a refused one or an expired lease can
 * never be written over. Times are UTC like every Prisma DateTime: `timezone('utc', now())`.
 */
@Injectable()
export class HighlightUploadCheckRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async changed(statement: {
    affectedCount(): { build(): Parameters<PrismaService['execute']>[0] };
  }): Promise<number> {
    return (await this.prisma.execute(statement.affectedCount().build())).affectedRows;
  }

  /** Atomically takes the oldest queued check whose lease is free and whose retry time is due. */
  async claimNext(owner: string, leaseMs: number): Promise<HighlightUploadClaim | null> {
    const leaseSeconds = leaseMs / 1000;
    const statement = this.prisma.raw.sql`
      UPDATE highlight_uploads AS u
         SET check_lease_owner = ${owner},
             check_lease_expires_at = timezone('utc', now()) + make_interval(secs => ${leaseSeconds}),
             check_generation = u.check_generation + 1,
             check_attempts = u.check_attempts + 1,
             check_retry_at = NULL,
             updated_at = timezone('utc', now())
        FROM (
          SELECT id FROM highlight_uploads
           WHERE status = 'VALIDATING'::"HighlightUploadStatus"
             AND check_queued_at IS NOT NULL
             AND check_max_seconds IS NOT NULL
             AND check_max_height IS NOT NULL
             AND check_max_bytes IS NOT NULL
             AND (check_lease_expires_at IS NULL OR check_lease_expires_at < timezone('utc', now()))
             AND (check_retry_at IS NULL OR check_retry_at <= timezone('utc', now()))
           ORDER BY check_queued_at, id
           LIMIT 1
           FOR UPDATE SKIP LOCKED
        ) AS next
       WHERE u.id = next.id
      RETURNING u.id, u.size_bytes, u.check_max_seconds, u.check_max_height, u.check_max_bytes,
                u.check_generation, u.check_attempts, u.check_queued_at`;
    const rows = await this.prisma.query(
      statement
        .returnsRow({
          id: 'pg/text@1',
          size_bytes: 'pg/int8@1',
          check_max_seconds: 'pg/int4@1',
          check_max_height: 'pg/int4@1',
          check_max_bytes: 'pg/int8@1',
          check_generation: 'pg/int4@1',
          check_attempts: 'pg/int4@1',
          check_queued_at: 'pg/timestamp-date@1',
        })
        .build(),
    );
    const row = rows[0];
    if (row === undefined) return null;
    return {
      id: row.id,
      sizeBytes: BigInt(row.size_bytes),
      maxSeconds: row.check_max_seconds,
      maxHeight: row.check_max_height,
      maxBytes: BigInt(row.check_max_bytes),
      generation: row.check_generation,
      attempts: row.check_attempts,
      queuedAt: row.check_queued_at,
    };
  }

  /** Extends the lease; false when the claim is no longer this worker's (then the check stops). */
  async renew(claim: HighlightUploadClaim, owner: string, leaseMs: number): Promise<boolean> {
    const leaseSeconds = leaseMs / 1000;
    const changed = await this.changed(this.prisma.raw.sql`
      UPDATE highlight_uploads
         SET check_lease_expires_at = timezone('utc', now()) + make_interval(secs => ${leaseSeconds}),
             updated_at = timezone('utc', now())
       WHERE id = ${claim.id} AND status = 'VALIDATING'::"HighlightUploadStatus"
         AND check_generation = ${claim.generation} AND check_lease_owner = ${owner}`);
    return changed === 1;
  }

  /** The file passed every check: READY, with what was measured and the moment of the clean scan. */
  async pass(
    claim: HighlightUploadClaim,
    owner: string,
    facts: HighlightUploadPassed,
  ): Promise<boolean> {
    const changed = await this.changed(this.prisma.raw.sql`
      UPDATE highlight_uploads
         SET status = 'READY'::"HighlightUploadStatus",
             duration_ms = ${facts.durationMs},
             width = ${param(facts.width, { codecId: 'pg/int4@1' })},
             height = ${param(facts.height, { codecId: 'pg/int4@1' })},
             sha256 = ${facts.sha256},
             scanned_at = timezone('utc', now()),
             check_lease_owner = NULL, check_lease_expires_at = NULL,
             updated_at = timezone('utc', now())
       WHERE id = ${claim.id} AND status = 'VALIDATING'::"HighlightUploadStatus"
         AND check_generation = ${claim.generation} AND check_lease_owner = ${owner}`);
    return changed === 1;
  }

  /** The file is refused for good; only the code is kept. */
  async refuse(
    claim: HighlightUploadClaim,
    owner: string,
    code: HighlightErrorCode,
  ): Promise<boolean> {
    const changed = await this.changed(this.prisma.raw.sql`
      UPDATE highlight_uploads
         SET status = 'REJECTED'::"HighlightUploadStatus", failure_code = ${code},
             check_lease_owner = NULL, check_lease_expires_at = NULL,
             updated_at = timezone('utc', now())
       WHERE id = ${claim.id} AND status = 'VALIDATING'::"HighlightUploadStatus"
         AND check_generation = ${claim.generation} AND check_lease_owner = ${owner}`);
    return changed === 1;
  }

  /** The scanner gave no verdict: hand the claim back, to be taken again after `delayMs`. */
  async retryLater(claim: HighlightUploadClaim, owner: string, delayMs: number): Promise<boolean> {
    const delaySeconds = delayMs / 1000;
    const changed = await this.changed(this.prisma.raw.sql`
      UPDATE highlight_uploads
         SET check_lease_owner = NULL, check_lease_expires_at = NULL,
             check_retry_at = timezone('utc', now()) + make_interval(secs => ${delaySeconds}),
             updated_at = timezone('utc', now())
       WHERE id = ${claim.id} AND status = 'VALIDATING'::"HighlightUploadStatus"
         AND check_generation = ${claim.generation} AND check_lease_owner = ${owner}`);
    return changed === 1;
  }
}
