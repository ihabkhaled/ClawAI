import { TIMELINE_MAX_EVENTS } from '../constants/claim.constants';
import { NumberKind } from '../enums/number-kind.enum';
import { TimelineEventKind } from '../enums/timeline-event-kind.enum';
import { numbersOf } from './claim-numbers.utility';
import type { AssessedClaim, TimelineEvent, ValidationItem } from '../types/validation.types';

/** Publish dates of the sources and the years the listed claims name, oldest first. */
export function timelineOf(
  items: readonly ValidationItem[],
  claims: readonly AssessedClaim[],
): TimelineEvent[] {
  const published = items.flatMap((item): TimelineEvent[] => {
    const at = Date.parse(item.publishedAt ?? '');
    return Number.isNaN(at)
      ? []
      : [
          {
            date: new Date(at).toISOString().slice(0, 10),
            kind: TimelineEventKind.PUBLISHED,
            itemId: item.id,
          },
        ];
  });
  const mentioned = claims.flatMap((claim): TimelineEvent[] => {
    const itemId = claim.evidence[0]?.itemId ?? '';
    return numbersOf(claim.text)
      .filter((number) => number.kind === NumberKind.YEAR)
      .map((number) => ({
        date: String(number.value),
        kind: TimelineEventKind.MENTIONED,
        itemId,
        claimId: claim.id,
      }));
  });
  return [...published, ...mentioned]
    .sort((left, right) => left.date.localeCompare(right.date))
    .slice(0, TIMELINE_MAX_EVENTS);
}
