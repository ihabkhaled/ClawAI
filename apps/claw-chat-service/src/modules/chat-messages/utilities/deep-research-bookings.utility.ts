import { DEEP_RESEARCH_BOOKINGS_SCHEMA } from '../constants/deep-research-report-funding.constants';
import type { DeepResearchPendingBookings } from '../types/deep-research-report-funding.types';

/** The ends of granted calls still to be booked; an unreadable list is an empty one. */
export function readPendingBookings(stored: string | null): DeepResearchPendingBookings {
  if (stored === null) {
    return new Map();
  }
  try {
    return new Map(DEEP_RESEARCH_BOOKINGS_SCHEMA.parse(JSON.parse(stored)));
  } catch {
    return new Map();
  }
}
