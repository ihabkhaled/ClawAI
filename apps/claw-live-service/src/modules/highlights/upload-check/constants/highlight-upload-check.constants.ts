import { constants } from 'node:fs';

// The isolated check of an uploaded video (ADR-259). Code constants on purpose: they are properties of the
// worker and of ClamAV, not product settings (the plan's length and the policy's height arrive on the row).

/** The one scanner. A container on the worker's own internal network `claw-highlight-scan`; nothing else reaches it. */
export const HIGHLIGHT_CLAMD_HOST = 'highlight-clamav';
export const HIGHLIGHT_CLAMD_PORT = 3310;

/** INSTREAM data goes in frames of this size (clamd accepts any frame up to its StreamMaxLength). */
export const HIGHLIGHT_CLAMD_FRAME_BYTES = 256 * 1024;
/** Opening the socket. */
export const HIGHLIGHT_CLAMD_CONNECT_TIMEOUT_MS = 5_000;
/** While the bytes are being sent: nothing moved for this long, the scanner is stuck. Never applied afterwards. */
export const HIGHLIGHT_CLAMD_IDLE_TIMEOUT_MS = 60_000;
/** Sending one stream, whole. */
export const HIGHLIGHT_CLAMD_SEND_TIMEOUT_MS = 10 * 60_000;
/**
 * After the last byte clamd is silent until it has scanned, so the verdict has its own bounded wait, scaled to the
 * stream: this base plus the size at this rate (`highlightClamdVerdictWaitMs`). Measured 13.7 MiB/s on a developer
 * host (1.5 GiB, 112 s); the rate here is about seven times slower. The largest stream waits about 19 minutes.
 * `MaxScanTime` in infra/clamav/clamd.conf stays above that (a tools test holds them together).
 */
export const HIGHLIGHT_CLAMD_VERDICT_BASE_WAIT_MS = 2 * 60_000;
export const HIGHLIGHT_CLAMD_VERDICT_MIN_BYTES_PER_SECOND = 2 * 1024 * 1024;
/** clamd's answer is one short line; a longer one is not clamd. */
export const HIGHLIGHT_CLAMD_REPLY_MAX_BYTES = 1024;
/** The zero-length frame that ends an INSTREAM. */
export const HIGHLIGHT_CLAMD_END_OF_STREAM = Buffer.alloc(4, 0);
export const HIGHLIGHT_CLAMD_INSTREAM_COMMAND = 'zINSTREAM\0';
/** The two lines clamd answers INSTREAM with that mean anything. `<signature>` is matched only to be thrown away. */
export const HIGHLIGHT_CLAMD_CLEAN_LINE = /^stream: OK$/u;
export const HIGHLIGHT_CLAMD_FOUND_LINE = /^stream: [^\r\n]{1,512} FOUND$/u;
/** A "FOUND" that is clamd's own scan limit, not a signature (checked before the name is thrown away). */
export const HIGHLIGHT_CLAMD_LIMIT_LINE =
  /^stream: Heuristics\.Limits\.Exceeded[^\r\n ]{0,128} FOUND$/u;

/** On shutdown, how long the loop waits for the check in flight before it lets go. */
export const HIGHLIGHT_UPLOAD_CHECK_SHUTDOWN_WAIT_MS = 20_000;
/** `O_NOFOLLOW` where the system has it: a link planted in an upload folder is refused, never opened. */
export const HIGHLIGHT_UPLOAD_NO_LINKS = constants.O_NOFOLLOW ?? 0;
/** What an open of a missing path answers. */
export const HIGHLIGHT_UPLOAD_MISSING_PATH_CODES: ReadonlySet<string> = new Set([
  'ENOENT',
  'ENOTDIR',
]);
/** How often the worker looks for a queued check. */
export const HIGHLIGHT_UPLOAD_CHECK_POLL_MS = 3_000;
/** A claim's lease; renewed while the check runs, so a dead worker's claim frees itself. */
export const HIGHLIGHT_UPLOAD_CHECK_LEASE_MS = 90_000;
export const HIGHLIGHT_UPLOAD_CHECK_RENEW_MS = 20_000;

/** A scanner that cannot be reached: tries before the upload is refused, with the wait before each retry. */
export const HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS = 4;
export const HIGHLIGHT_UPLOAD_CHECK_RETRY_DELAYS_MS: readonly number[] = [15_000, 45_000, 120_000];
/** From the queue to the refusal, whatever the attempts did. */
export const HIGHLIGHT_UPLOAD_CHECK_BUDGET_MS = 40 * 60_000;

/** The first bytes read for the signature check (an ISO-BMFF box header is 12 bytes, EBML 4). */
export const HIGHLIGHT_UPLOAD_SNIFF_BYTES = 16;
/** ISO base media (MP4, MOV): bytes 4..8 spell `ftyp`. Matroska and WebM: the EBML magic. */
export const HIGHLIGHT_UPLOAD_FTYP_OFFSET = 4;
/**
 * The first atoms a real MP4 or QuickTime file opens with (what ffmpeg's own MOV probe takes): `ftyp` almost always, but
 * an older QuickTime file may open with `wide`, `free`, `skip`, `junk`, `pnot`, `mdat` or `moov`.
 */
export const HIGHLIGHT_UPLOAD_FIRST_ATOMS: readonly string[] = [
  'ftyp',
  'moov',
  'mdat',
  'free',
  'skip',
  'wide',
  'pnot',
  'junk',
];
export const HIGHLIGHT_UPLOAD_ATOM_BYTES = 4;
export const HIGHLIGHT_UPLOAD_EBML = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);

/**
 * A link download's own magic bytes (audit gap G3). A download can be MP4/MOV, Matroska/WebM, MPEG-TS or FLV
 * (`HIGHLIGHT_SOURCE_EXTENSIONS`), so its sniff knows two more families than an upload's. An MPEG transport stream
 * has no header: three 188-byte packets that each start with 0x47 are the signature, so the head read is 377 bytes.
 */
export const HIGHLIGHT_SOURCE_TS_SYNC = 0x47;
export const HIGHLIGHT_SOURCE_TS_PACKET_BYTES = 188;
export const HIGHLIGHT_SOURCE_TS_PACKETS = 3;
export const HIGHLIGHT_SOURCE_FLV = Buffer.from([0x46, 0x4c, 0x56, 0x01]);
export const HIGHLIGHT_SOURCE_SNIFF_BYTES =
  HIGHLIGHT_SOURCE_TS_PACKET_BYTES * (HIGHLIGHT_SOURCE_TS_PACKETS - 1) + 1;

/** Why the scanner gave no verdict. Only this category reaches a log, never an address, a message or a signature. */
export enum HighlightClamdFailure {
  UNREACHABLE = 'UNREACHABLE',
  TIMEOUT = 'TIMEOUT',
  PROTOCOL = 'PROTOCOL',
  OVERSIZE = 'OVERSIZE',
  /** clamd's own limits (`Heuristics.Limits.Exceeded.*`): the file could not be fully scanned. */
  SCAN_LIMIT = 'SCAN_LIMIT',
  FILE = 'FILE',
}

/**
 * The worker-private copy an upload is checked from (attack review of ADR-259, item 1). The API container writes the
 * uploads volume, so the original can change after it was read; the check reads it once into this folder under the
 * worker's own work volume (`work/upload-check/<id>-g<generation>.bin`, mode 0400) and the sniff, the scan and ffprobe
 * all read the copy. It is removed when the check ends; one a crashed worker left is removed after this age.
 */
export const HIGHLIGHT_UPLOAD_CHECK_COPY_DIRECTORY = 'upload-check';
export const HIGHLIGHT_UPLOAD_CHECK_COPY_STALE_MS = 6 * 60 * 60_000;
/** The loop looks for stale copies this often (and at start), not only once at boot. */
export const HIGHLIGHT_UPLOAD_CHECK_COPY_PURGE_MS = 10 * 60_000;
export const HIGHLIGHT_UPLOAD_CHECK_COPY_READ_BYTES = 1024 * 1024;
export const HIGHLIGHT_UPLOAD_CHECK_COPY_DIRECTORY_MODE = 0o700;
export const HIGHLIGHT_UPLOAD_CHECK_COPY_WRITE_MODE = 0o600;
export const HIGHLIGHT_UPLOAD_CHECK_COPY_SEALED_MODE = 0o400;

// The scanner's own health (ADR-259 amendment): the worker asks clamd about itself over the path it already has and
// writes one row; live-service's `/health` reads the row. Nothing else gets a route to the scanner.
export const HIGHLIGHT_CLAMD_VERSION_COMMAND = 'zVERSION\0';
export const HIGHLIGHT_CLAMD_VERSION_TIMEOUT_MS = 5_000;
/** `ClamAV 1.5.5/27840/Wed Dec  2 08:23:05 2026`, split at `/`; the last two parts are absent with no database. */
export const HIGHLIGHT_CLAMD_VERSION_PROGRAM = /^ClamAV \d[\w.+-]{0,40}$/u;
export const HIGHLIGHT_CLAMD_VERSION_DATABASE = /^\d{1,9}$/u;
export const HIGHLIGHT_CLAMD_VERSION_BUILT =
  /^[A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]?\d \d{2}:\d{2}:\d{2} \d{4}$/u;
export const HIGHLIGHT_CLAMD_VERSION_MONTHS: readonly string[] = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
/** The one row of `highlight_scanner_health` (a CHECK constraint refuses any other id). */
export const HIGHLIGHT_SCANNER_HEALTH_ID = 'highlight-clamav';
export const HIGHLIGHT_SCANNER_PROBE_MS = 60_000;
/** Probes in a row with no answer before the row says unreachable: one slow or lost reply is not an outage. */
export const HIGHLIGHT_SCANNER_MISSES_BEFORE_DOWN = 2;
/** How far ahead of the reader's clock a heartbeat may be. Further ahead is not a heartbeat. */
export const HIGHLIGHT_SCANNER_CLOCK_SKEW_MS = 60_000;
/** A row the worker has not rewritten for this long says nothing good about the scanner. */
export const HIGHLIGHT_SCANNER_HEARTBEAT_STALE_MS = 5 * 60_000;
/** ClamAV publishes the daily database every day; older than two days means updates are not arriving. */
export const HIGHLIGHT_SCANNER_SIGNATURE_MAX_AGE_MS = 48 * 60 * 60_000;
