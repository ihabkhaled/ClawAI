/**
 * Cross-replica cancellation for in-flight model runs.
 *
 * The Stop button posts to whichever replica nginx picks, but the run — and the
 * AbortController wired into its provider connection — lives on whichever
 * replica consumed the RabbitMQ message. Without a broadcast, Stop lands on the
 * wrong instance three times in four and silently does nothing: the endpoint
 * returns, the spinner clears, and the model keeps generating and keeps being
 * billed.
 */

/** Broadcast channel. Every replica listens and aborts its own run if it has one. */
import { FILE_WORK_LOOK_MAX_MS } from '../../file-turn/constants/file-turn.constants';

export const STREAM_CANCEL_CHANNEL = 'claw:chat:cancel';

/** A new turn began: every OTHER replica ends its run of the thread as replaced (not a user Stop). */
export const STREAM_REPLACE_CHANNEL = 'claw:chat:replace';

/**
 * Marks a run as in flight, so `cancel` can answer "was there anything to stop"
 * without asking every replica.
 *
 * Deleting this key IS the answer: `DEL` returns 1 only for the caller that
 * actually removed it, so two concurrent Stops cannot both report success.
 */
export const STREAM_CANCEL_ACTIVE_KEY_PREFIX = 'claw:chat:run:';

/**
 * Ceiling on how long a run may be considered in flight.
 *
 * Exists for the replica that dies mid-run: `release` never happens, and
 * without an expiry the key would advertise a run that no process is executing
 * for the rest of the deployment's life. An hour is far longer than any real
 * run, so it never truncates a live one.
 */
export const STREAM_CANCEL_ACTIVE_TTL_SECONDS = 3600;

/**
 * A Stop pressed while research runs must also stop the answer that follows it. Research runs on the
 * replica that took the HTTP request; the answer runs on whichever replica consumes the RabbitMQ job.
 * So research leaves this marker, and the next `register` for the thread (on any replica) consumes it
 * and starts already aborted, through the normal cancel path. A safety net, not a business number: the
 * next message of the thread clears it (`forgetCarriedStop`), so it only has to outlast the wait between
 * the Stop and the turn that reaches this service. It was 20 s, and a Stop pressed while routing read the
 * message (up to 25 s, FILE_WORK_LOOK_MAX_MS) was gone before the turn arrived: the answer was made as if
 * nobody had pressed it (found in a browser, 2026-12-23). Short enough that a turn whose answer never
 * registers cannot stop the user's next message for long.
 */
export const STREAM_CANCEL_CARRY_KEY_PREFIX = 'claw:chat:stop-carry:';
// invariant(math): four times routing's longest read, so it outlasts the read, the queue and a slow start; the next message clears it either way.
export const STREAM_CANCEL_CARRY_TTL_SECONDS = (FILE_WORK_LOOK_MAX_MS / 1000) * 4;

/** Abort message when `register` replaces a run on the same key: not a user Stop, so never carried. */
export const STREAM_RUN_REPLACED_MESSAGE = 'Replaced by a newer run on the same thread';

/** Abort message when a report writer finds its lock taken by another replica: not a user Stop either. */
export const STREAM_RUN_LOCK_LOST_MESSAGE = 'Another replica writes this report now';
