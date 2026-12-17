import type { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import type { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import type { PlatformContentStatus } from '../enums/platform-content-status.enum';

/** What an adapter recognised in a URL. */
export type PlatformContentMatch = {
  /** Display name used in answers and honest refusals, e.g. `YouTube`. */
  platform: string;
  /** The URL the platform itself would show; the record carries it. */
  canonicalUrl: string;
  kind: PlatformContentKind;
  /** Adapter-private parts of the URL (an id, an owner), already validated by `match`. */
  params: Readonly<Record<string, string>>;
};

export type PlatformContentComment = {
  author?: string;
  text: string;
  publishedAt?: string;
};

export type PlatformContentTranscriptLine = { t?: number; text: string };

/** One public post, video or page, as plain data. Nothing is stored. */
export type PlatformContentRecord = {
  platform: string;
  canonicalUrl: string;
  kind: PlatformContentKind;
  title?: string;
  caption?: string;
  author?: string;
  /** ISO 8601 when the platform gave a parseable date. */
  publishedAt?: string;
  thumbnailUrl?: string;
  transcript?: PlatformContentTranscriptLine[];
  imageNotes?: string[];
  /** At most `PLATFORM_CONTENT_MAX_COMMENTS`; the service enforces it for every adapter. */
  comments: PlatformContentComment[];
  provenance: PlatformContentProvenance;
  warnings: string[];
};

export type PlatformContentBlocked = {
  blocked: true;
  reason: PlatformContentBlockedReason;
  message: string;
};

export type PlatformContentReadResult = PlatformContentRecord | PlatformContentBlocked;

export type PlatformFetchOptions = {
  /** The `Accept` header, e.g. `application/json`. */
  accept: string;
  /** Capped by `PLATFORM_CONTENT_MAX_BODY_BYTES` whatever is asked. */
  maxBytes?: number;
};

/** A body that was fetched through the SSRF-safe path and judged clean by the scanner. */
export type PlatformFetched = { blocked?: undefined; text: string; url: string };

export type PlatformContentContext = {
  /** One deadline for the whole read (ADR-248). */
  signal: AbortSignal;
  /**
   * GET one public URL. Refuses (never sends) a URL whose host is not in the adapter's `hosts`; the body
   * is scanned before it is returned, and a scanner that is down or unsure gives a `scan-refused` block.
   */
  fetchPublic(
    url: string,
    options: PlatformFetchOptions,
  ): Promise<PlatformFetched | PlatformContentBlocked>;
};

/** What an adapter can add beyond the basic record. Documented flags, not code. */
export type PlatformContentCapabilities = {
  /**
   * The adapter reads the captions the platform publishes without a sign-in, when an item has them (ADR-288).
   * YouTube stays false: its captions need a token, and live-service reads them (ADR-271).
   */
  transcript: boolean;
  comments: boolean;
};

export interface PlatformContentAdapter {
  /** Stable, unique, kebab-case: `oembed-youtube`. */
  readonly id: string;
  /**
   * Every host this adapter may FETCH (API or page host, lower case, exact). `ctx.fetchPublic` refuses any
   * other host; each host must also be on `PLATFORM_API_FIXED_HOSTS`.
   */
  readonly hosts: readonly string[];
  readonly capabilities?: PlatformContentCapabilities;
  /** Pure: no I/O. null = not this adapter's URL. */
  match(url: URL): PlatformContentMatch | null;
  read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult>;
}

/** What `POST /internal/platform-content/read` answers. */
export type PlatformContentOutcome =
  | { status: PlatformContentStatus.OK; record: PlatformContentRecord; costMicroUsd?: number }
  | {
      status: PlatformContentStatus.BLOCKED;
      platform: string;
      reason: PlatformContentBlockedReason;
      message: string;
      /** What paid vendor reads of this link cost, set only when above 0 (the job books it once). */
      costMicroUsd?: number;
    }
  | { status: PlatformContentStatus.UNSUPPORTED; message: string }
  | { status: PlatformContentStatus.DISABLED; message: string };

export type PlatformContentReadRequest = {
  url: string;
  userId: string;
  timeoutMs?: number | undefined;
  /**
   * Set only by a Deep research job (in this process, never by a route): the job that may spend money on a paid
   * read of the public link after our own server was refused (ADR-309). Absent, no vendor is ever asked.
   */
  deepResearchJobId?: string | undefined;
  /** Money the job has left under its cap, in micro-USD: a paid read that could cost more is not asked. Null or absent: no cap given. */
  deepResearchBudgetMicroUsd?: number | null | undefined;
};
