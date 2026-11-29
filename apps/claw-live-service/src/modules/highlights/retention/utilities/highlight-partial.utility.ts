import { HIGHLIGHT_PARTIAL_FILE_MARKER } from '../../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_PARTIAL_GENERATION_PATTERN } from '../constants/highlight-retention.constants';

/**
 * True for `<name>.part-<g>…` with g below the job's current generation: its writer lost the lease.
 * A name with no readable generation is kept.
 */
export function isStalePartialName(fileName: string, currentGeneration: number): boolean {
  const marker = fileName.lastIndexOf(HIGHLIGHT_PARTIAL_FILE_MARKER);
  if (marker === -1) return false;
  const rest = fileName.slice(marker + HIGHLIGHT_PARTIAL_FILE_MARKER.length);
  const digits = HIGHLIGHT_PARTIAL_GENERATION_PATTERN.exec(rest)?.[0];
  return digits !== undefined && Number(digits) < currentGeneration;
}
