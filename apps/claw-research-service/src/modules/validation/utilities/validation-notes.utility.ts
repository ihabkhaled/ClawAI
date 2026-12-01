import {
  VALIDATION_COPIES_NOTE,
  VALIDATION_DISAGREEMENT_NOTE,
  VALIDATION_MAX_DISAGREEMENT_NOTES,
  VALIDATION_MAX_NOTE_HOSTS,
  VALIDATION_SAFE_HOST_PATTERN,
} from '../constants/notes.constants';
import type { ClaimDisagreement, EvidenceValidation } from '../types/validation.types';

/**
 * The warning lines that carry validation to the answer: chat prints
 * `bundle.warnings` with the evidence. Host names (checked shape), figures and
 * unit codes only, never page text.
 */
export function validationNotesOf(validation: EvidenceValidation | null): string[] {
  if (validation === null) {
    return [];
  }
  return [
    ...copyNotes(validation),
    ...validation.disagreements
      .flatMap(disagreementNote)
      .slice(0, VALIDATION_MAX_DISAGREEMENT_NOTES),
  ];
}

/** One line for the largest group of copies, when it spans at least two sites. */
function copyNotes({ clusters, sources }: EvidenceValidation): string[] {
  const largest = [...clusters].sort(
    (left, right) => right.itemIds.length - left.itemIds.length,
  )[0];
  const hostById = new Map(sources.map((source) => [source.itemId, source.host]));
  const hosts = safeHosts((largest?.itemIds ?? []).map((id) => hostById.get(id) ?? ''));
  return hosts.length < 2
    ? []
    : [
        VALIDATION_COPIES_NOTE.replace(
          '{HOSTS}',
          hosts.slice(0, VALIDATION_MAX_NOTE_HOSTS).join(', '),
        ),
      ];
}

function disagreementNote(disagreement: ClaimDisagreement): string[] {
  const sides = disagreement.sides.filter((side) => VALIDATION_SAFE_HOST_PATTERN.test(side.host));
  return sides.length < 2
    ? []
    : [
        VALIDATION_DISAGREEMENT_NOTE.replace(
          '{SIDES}',
          sides.map((side) => `${side.host}: ${side.figures.join(', ')}`).join('; '),
        ),
      ];
}

function safeHosts(hosts: readonly string[]): string[] {
  return [...new Set(hosts.filter((host) => VALIDATION_SAFE_HOST_PATTERN.test(host)))];
}
