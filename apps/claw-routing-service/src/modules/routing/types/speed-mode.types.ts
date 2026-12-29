import type { ModalityFit } from '../../../common/enums/modality-fit.enum';
import type { RoutingMode } from '../../../generated/prisma';
import type { FallbackEntry, RoutingDecisionResult } from './routing.types';

/**
 * The two modes the speed ranking serves. Spelled as `typeof` enum members
 * because a Prisma enum member is a value, not a type, and cannot be used
 * directly in a type position (TS2702).
 */
export type SpeedMode = typeof RoutingMode.LOW_LATENCY | typeof RoutingMode.HIGH_REASONING;

/**
 * One priced candidate: the entry routing would hand back, the price the two
 * speed modes sort on, and the modality fit the eligibility filter already
 * worked out for the turn's attachments.
 */
export interface PricedCandidate {
  entry: FallbackEntry;
  outputPerMillionMicroUsd: number;
  modalityFit: ModalityFit | undefined;
}

/** What differs between the two speed decisions besides the pick. */
export type SpeedDecisionShape = Pick<
  RoutingDecisionResult,
  'reasonTags' | 'costClass' | 'confidence'
>;
