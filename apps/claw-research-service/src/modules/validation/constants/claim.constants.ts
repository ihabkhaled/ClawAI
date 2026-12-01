import { EvidenceStatus } from '../enums/evidence-status.enum';

/** Characters of one source read for claims. */
export const CLAIM_MAX_SOURCE_CHARS = 20_000;
export const CLAIM_MIN_SENTENCE_CHARS = 20;
export const CLAIM_MAX_SENTENCE_CHARS = 400;
/** Sentences kept per source for matching. */
export const CLAIM_MAX_SENTENCES_PER_SOURCE = 150;
/** Sentences of one source that may start a claim. */
export const CLAIM_MAX_CANDIDATES_PER_SOURCE = 6;
/** Claims assessed per run. */
export const CLAIM_MAX_ASSESSED = 40;
/** Claims kept in the bundle. */
export const CLAIM_MAX_IN_BUNDLE = 10;
/** Evidence edges kept per claim. */
export const CLAIM_MAX_EDGES = 8;
/** Topic words a claim sentence must share with the question or its queries. */
export const CLAIM_MIN_TOPIC_TOKENS = 2;
/** Two sentences are about the same point from this many shared topic words ... */
export const CLAIM_MATCH_MIN_SHARED = 3;
/** ... covering this share of the shorter sentence's topic words. */
export const CLAIM_MATCH_MIN_OVERLAP = 0.5;
/** A disagreement needs a closer match than support: a false "sources disagree" misleads. */
export const CLAIM_CONTRADICT_MIN_SHARED = 4;
export const CLAIM_CONTRADICT_MIN_OVERLAP = 0.5;
/**
 * Two different figures are a disagreement only within this factor of each other:
 * 109 m and 5 m, or 0.86 m and 8,848 m, are measures of different things.
 */
export const CLAIM_CONTRADICT_MAX_RATIO = 3;
/** Two figures of one unit within this relative distance are the same figure. */
export const CLAIM_NUMBER_TOLERANCE = 0.005;

/** Independent sources needed for STRONGLY_SUPPORTED without an official or academic one. */
export const CLAIM_STRONG_INDEPENDENT = 3;
/** Independent sources needed for VERIFIED (one of them official or academic). */
export const CLAIM_VERIFIED_INDEPENDENT = 3;

/** Order claims are listed in: what the reader must know first. */
export const CLAIM_STATUS_ORDER: readonly EvidenceStatus[] = [
  EvidenceStatus.CONTRADICTED,
  EvidenceStatus.DISPUTED,
  EvidenceStatus.VERIFIED,
  EvidenceStatus.STRONGLY_SUPPORTED,
  EvidenceStatus.PARTIALLY_SUPPORTED,
  EvidenceStatus.UNVERIFIED,
  EvidenceStatus.INSUFFICIENT_EVIDENCE,
];

/** Statuses that say sources agree; denial wording caps them to UNVERIFIED. */
export const CLAIM_CORROBORATED_STATUSES: ReadonlySet<EvidenceStatus> = new Set([
  EvidenceStatus.VERIFIED,
  EvidenceStatus.STRONGLY_SUPPORTED,
  EvidenceStatus.PARTIALLY_SUPPORTED,
]);

export const TIMELINE_MAX_EVENTS = 20;

/** Years a bare four-digit number may be. */
export const CLAIM_YEAR_MIN = 1800;
export const CLAIM_YEAR_MAX = 2100;

/**
 * Month names: two sentences about different months are not a disagreement.
 * Written as they look after `normaliseText` (lower case, folded Arabic letters).
 */
export const CLAIM_MONTH_WORDS: ReadonlyMap<string, number> = new Map(
  [
    [
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'december',
    ],
    [
      'janvier',
      'février',
      'mars',
      'avril',
      'mai',
      'juin',
      'juillet',
      'août',
      'septembre',
      'octobre',
      'novembre',
      'décembre',
    ],
    [
      'enero',
      'febrero',
      'marzo',
      'abril',
      'mayo',
      'junio',
      'julio',
      'agosto',
      'septiembre',
      'octubre',
      'noviembre',
      'diciembre',
    ],
    [
      'januar',
      'februar',
      'märz',
      'april',
      'mai',
      'juni',
      'juli',
      'august',
      'september',
      'oktober',
      'november',
      'dezember',
    ],
    [
      'يناير',
      'فبراير',
      'مارس',
      'ابريل',
      'مايو',
      'يونيو',
      'يوليو',
      'اغسطس',
      'سبتمبر',
      'اكتوبر',
      'نوفمبر',
      'ديسمبر',
    ],
  ].flatMap((months) => months.map((name, index): [string, number] => [name, index + 1])),
);
