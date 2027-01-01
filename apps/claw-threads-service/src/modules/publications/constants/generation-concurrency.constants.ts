/**
 * How many of the owner's newest draft publications are checked against the generation
 * service when counting active generations. Only drafts can be active, and an owner cannot
 * have more than the cap (`threads.maxActiveGenerationsPerOwner`, at most 6) active, so a
 * window this size always reaches them in practice.
 *
 * The cap itself is a registry setting (rule 76). It must stay at or above the owner running cap of
 * thread-generation-service, or a Thread that passes this check is refused one hop later.
 */
// invariant(math): the scan window must stay above the highest cap the setting allows (6), or an owner with many failed drafts could hide an active one from the count
export const ACTIVE_GENERATION_SCAN_LIMIT = 25;

/** Attempts for a Serializable transaction that lost a write conflict (PostgreSQL 40001 or 40P01). */
export const SERIALIZATION_RETRY_ATTEMPTS = 4;

/** Base wait between serialization retries; doubled each attempt, never more than a second in total. */
export const SERIALIZATION_RETRY_BASE_DELAY_MS = 20;

/** The most jobs one orphan-repair call may look at. */
export const ORPHAN_REPAIR_MAX_JOBS = 50;
