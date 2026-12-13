import { HighlightSourceFetchTestStatus } from '@claw/shared-types';
import type { HighlightSourceFetchQuality } from '@claw/shared-types';

import type { HighlightSourceFetchNumberKey } from '@/types/highlight-source-fetch.types';

/** The source qualities the paid fetch offers, lowest first (ADR-302). 144p and 240p are never offered. */
export const HIGHLIGHT_SOURCE_FETCH_QUALITIES: readonly HighlightSourceFetchQuality[] = [
  360, 480, 720, 1080,
];

/** Held by the form only until the stored settings arrive; the card is not shown before that. The stored value is the server's. */
export const HIGHLIGHT_SOURCE_FETCH_PLACEHOLDER_QUALITY: HighlightSourceFetchQuality = 720;

/** The server's bounds of the three numbers (the server stays the authority on save). */
export const HIGHLIGHT_SOURCE_FETCH_BOUNDS: Readonly<
  Record<HighlightSourceFetchNumberKey, { min: number; max: number }>
> = {
  // invariant(db-column): mirrors the CHECK constraint highlight_source_fetch_config_attempts_check
  maxAttemptsPerJob: { min: 1, max: 5 },
  // invariant(db-column): mirrors the CHECK constraint highlight_source_fetch_config_calls_check
  maxCallsPerDay: { min: 0, max: 100_000 },
  // invariant(db-column): mirrors the CHECK constraint highlight_source_fetch_config_timeout_check
  requestTimeoutSeconds: { min: 30, max: 300 },
};

/** The order the numbers appear in, with their label keys. */
export const HIGHLIGHT_SOURCE_FETCH_NUMBER_FIELDS: readonly {
  key: HighlightSourceFetchNumberKey;
  labelKey: string;
}[] = [
  { key: 'maxAttemptsPerJob', labelKey: 'highlights.admin.sourceFetchMaxAttempts' },
  { key: 'maxCallsPerDay', labelKey: 'highlights.admin.sourceFetchMaxCalls' },
  { key: 'requestTimeoutSeconds', labelKey: 'highlights.admin.sourceFetchTimeout' },
];

/** The sentence shown for each answer of the "Test" button. */
export const HIGHLIGHT_SOURCE_FETCH_TEST_KEYS: Readonly<
  Record<HighlightSourceFetchTestStatus, string>
> = {
  [HighlightSourceFetchTestStatus.OK]: 'highlights.admin.sourceFetchTestOk',
  [HighlightSourceFetchTestStatus.NO_TOKEN]: 'highlights.admin.sourceFetchTestNoToken',
  [HighlightSourceFetchTestStatus.REJECTED]: 'highlights.admin.sourceFetchTestRejected',
  [HighlightSourceFetchTestStatus.UNREACHABLE]: 'highlights.admin.sourceFetchTestUnreachable',
};
