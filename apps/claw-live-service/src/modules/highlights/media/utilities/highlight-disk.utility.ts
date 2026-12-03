// Disk arithmetic: size estimates, per-job reservations and admission. Pure.

import { HIGHLIGHT_CLAMD_MAX_STREAM_BYTES } from '../../contracts/constants/highlight-policy.constants';
import {
  HIGHLIGHT_ESTIMATE_MARGIN_PERCENT,
  HIGHLIGHT_FALLBACK_BYTES_PER_SECOND,
  HIGHLIGHT_SCRATCH_BYTES_PER_SECOND,
  HIGHLIGHT_SCRATCH_MIN_BYTES,
} from '../constants/highlight-media.constants';
import type {
  HighlightDiskAdmission,
  HighlightDiskAssetBytes,
  HighlightDiskReservation,
  HighlightDiskTotals,
} from '../types/highlight-media-module.types';

function larger(first: bigint, second: bigint): bigint {
  return first > second ? first : second;
}

/**
 * The most a link download may be (audit gap G3): the policy's cap, and never more than ClamAV can scan in one
 * stream (2 GiB minus 3, ADR-259). A bigger file could only be refused after it was downloaded, so the download
 * itself (yt-dlp's size cap, the wire cap, the watchdog) stops at this figure.
 */
export function highlightLinkSourceMaxBytes(policyMaxBytes: number): bigint {
  const scannable = BigInt(HIGHLIGHT_CLAMD_MAX_STREAM_BYTES);
  const allowed = BigInt(policyMaxBytes);
  return allowed < scannable ? allowed : scannable;
}

/** The source size to plan for: the site's figure (or a high-rate guess) plus the margin. */
export function highlightSourceBytesEstimate(
  durationMs: number,
  reportedBytes: number | null,
): bigint {
  const guess = (durationMs / 1000) * HIGHLIGHT_FALLBACK_BYTES_PER_SECOND;
  const base = reportedBytes !== null && reportedBytes > 0 ? reportedBytes : guess;
  return (BigInt(Math.ceil(base)) * BigInt(HIGHLIGHT_ESTIMATE_MARGIN_PERCENT)) / 100n;
}

/** `max(2 x estimate, estimate + scratch)`: a merge holds its inputs and its output. */
export function highlightReservationBytes(estimatedBytes: bigint, durationMs: number): bigint {
  const scratch = larger(
    BigInt(Math.ceil(durationMs / 1000)) * BigInt(HIGHLIGHT_SCRATCH_BYTES_PER_SECOND),
    BigInt(HIGHLIGHT_SCRATCH_MIN_BYTES),
  );
  return larger(estimatedBytes * 2n, estimatedBytes + scratch);
}

/**
 * What the volume is committed to. A job counts the larger of its reservation and its files, so a
 * downloaded source is never counted twice.
 */
export function highlightDiskTotals(
  reservations: readonly HighlightDiskReservation[],
  assets: readonly HighlightDiskAssetBytes[],
): HighlightDiskTotals {
  const held = new Map(assets.map((asset) => [asset.jobId, asset.bytes]));
  let usedBytes = 0n;
  let unwrittenBytes = 0n;
  const reservedJobs = new Set<string>();
  for (const { jobId, reservedBytes } of reservations) {
    const files = held.get(jobId) ?? 0n;
    reservedJobs.add(jobId);
    usedBytes += larger(reservedBytes, files);
    unwrittenBytes += larger(reservedBytes - files, 0n);
  }
  for (const [jobId, bytes] of held) if (!reservedJobs.has(jobId)) usedBytes += bytes;
  return { usedBytes, unwrittenBytes };
}

/**
 * Whether `bytes` may be reserved for the job: inside the budget AND the free space left after every
 * unwritten reservation stays above the floor.
 */
export function highlightDiskAdmits(request: HighlightDiskAdmission): boolean {
  const others = request.reservations.filter((entry) => entry.jobId !== request.jobId);
  const totals = highlightDiskTotals(
    [...others, { jobId: request.jobId, reservedBytes: request.bytes }],
    request.assets,
  );
  return (
    totals.usedBytes <= request.budgetBytes &&
    request.freeBytes - totals.unwrittenBytes >= request.minFreeBytes
  );
}
