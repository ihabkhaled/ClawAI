/*
 * The short one-call report that finished jobs used to get (ADR-281) is no longer written: the report is now
 * written by chat-service from the job's sources and notes (ADR-307). Jobs finished before that keep the report
 * they were given, and this is what reading one needs.
 */

/** A report still being written this long after the job ended belongs to a process that died. */
export const DEEP_JOB_REPORT_STALE_MS = 5 * 60_000; // invariant(timeout): reads a half-written legacy report as unavailable
