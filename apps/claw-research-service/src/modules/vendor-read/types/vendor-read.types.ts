import type { PlatformContentRecord } from '../../platform-content/types/platform-content.types';
import type { SearchProvider } from '../../../generated/prisma';
import type { SearchResult } from '../../search/types/search.types';
import type {
  PlatformReadKind,
  PlatformReadMode,
  VendorPlatform,
} from '../enums/platform-read-kind.enum';
import type { VendorReadFailure } from './vendor-read-error';
import type { ActorConfig, VendorFields } from '../schemas/vendor-read-config.schema';

/** One thing a vendor returned, after the checks: text cut to a size, an http(s) link without a login. */
export type VendorItem = {
  url: string | undefined;
  title: string | undefined;
  text: string | undefined;
  author: string | undefined;
  publishedAt: string | undefined;
};

/** The sizes an item's text is cut to, read from the registry once per call. */
export type VendorTextLimits = {
  textMaxChars: number;
};

/** How to read the items of a reply. */
export type VendorReplySpec = {
  itemsPath: string;
  fields: VendorFields;
  maxItems: number;
};

/** What a vendor call came back with. `costMicroUsd` is what the vendor reported, never below what it says it charged. */
export type VendorCallResult = {
  items: VendorItem[];
  costMicroUsd: number;
};

/** A provider row, reduced to what a vendor read needs. Never holds the key. */
export type VendorRow = {
  providerId: string;
  name: string;
  kind: 'ACTOR_RUN' | 'GENERIC_HTTP';
  platform: VendorPlatform;
  what: PlatformReadKind;
  mode: PlatformReadMode;
  actor: ActorConfig | null;
  spec: VendorReplySpec;
  /** What one call is expected to cost, for the cap check, in micro-USD. */
  reserveMicroUsd: number;
};

/** Why a vendor step did not run or did not deliver. */
export enum VendorSkipReason {
  PLATFORM_OFF = 'PLATFORM_OFF',
  NO_ROW = 'NO_ROW',
  JOB_CAP = 'JOB_CAP',
  DAY_CAP = 'DAY_CAP',
  CAP_UNREADABLE = 'CAP_UNREADABLE',
  OUT_OF_CREDIT = 'OUT_OF_CREDIT',
  FAILED = 'FAILED',
  NOT_PUBLIC = 'NOT_PUBLIC',
}

/** A search result from a social platform: an ordinary search result plus who wrote it and where. */
export type SocialSearchResult = SearchResult & {
  platform: string;
  authorHandle: string | null;
};

export type SocialSearchSkip = { platform: VendorPlatform; reason: VendorSkipReason };

export type SocialSearchOutcome = {
  results: SocialSearchResult[];
  skipped: SocialSearchSkip[];
  /** What the vendors reported charging for this search, in micro-USD (for the job's cost ledger). */
  costMicroUsd: number;
};

export type SocialSearchRequest = {
  /** The Deep research job the money is counted against. Never sent to a vendor. */
  jobId: string;
  query: string;
  languages: readonly string[];
  /** Money left under the job's own cap, in micro-USD; null or absent means no cap from the caller. A row that could cost more than what is left is skipped. */
  budgetMicroUsd?: number | null;
  /** The platforms that fit the question; none given means every platform that is switched on. */
  platforms?: readonly VendorPlatform[];
};

/** One enabled vendor row with its provider record (needed for the key). */
export type VendorRowEntry = { row: VendorRow; provider: SearchProvider };

/** `costMicroUsd` is what this call is booked at, on every path: 0 when no vendor was asked, the vendor-reported or capped charge otherwise. */
/** The paid read of one public link: the record (or null) and what the calls cost, also when they gave nothing. */
export type VendorLinkRead = { record: PlatformContentRecord | null; costMicroUsd: number };

export type VendorCallOutcome = { costMicroUsd: number } & (
  { skipped: null; result: VendorCallResult } | { skipped: VendorSkipReason; result: null }
);

/** A call's outcome with what it failed with, for the admin Try (a fixed sentence is chosen from it, never the vendor's text). */
export type VendorTryOutcome = {
  outcome: VendorCallOutcome;
  failure: VendorReadFailure | null;
  /** The status and kind of refusal the vendor named (`HTTP 400 (kind)`), cut from a fixed sentence; never the vendor's text. */
  detail?: string;
};

/** The money caps of paid vendor reads, in micro-USD. */
export type VendorCaps = {
  jobMicroUsd: number;
  dayMicroUsd: number;
  facebookJobMicroUsd: number;
  facebookDayMicroUsd: number;
};

/** What one admin Try or Test of a paid vendor row may spend and ask for. */
export type VendorTryLimits = {
  maxChargeMicroUsd: number;
  maxItems: number;
};

/** The numbers one vendor call needs. Read per call, so an admin edit applies at once. */
export type VendorCallSettings = {
  resultsPerPlatform: number;
  runTimeoutSeconds: number;
  pollIntervalMs: number;
  callTimeoutMs: number;
  spendRedisTimeoutMs: number;
  textMaxChars: number;
};

/** One money counter (a job's or a day's, general or Facebook's own). */
export type VendorSpendCounter = {
  key: string;
  cap: number;
  ttlSeconds: number;
  reason: VendorSkipReason;
};

/** Money held for one vendor call until it is settled with what was really charged. */
export type VendorReservation = {
  readonly jobId: string;
  readonly platform: VendorPlatform;
  readonly reservedMicroUsd: number;
  readonly counters: readonly VendorSpendCounter[];
};
