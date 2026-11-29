/**
 * The rolling hash `findShadowingLink` uses to test every ancestor of an archive entry against
 * the archive's link paths in one pass (archive-policy.utility.ts, 2026-11-29).
 *
 * Building each ancestor as a string cost the product of the path's length and its depth: one
 * 65,535-character entry name `a/a/a/…` took 5.3 s and 1 GB of heap, enough to stop the service.
 * The hash is only a filter: every hit is confirmed by comparing the text, so a collision costs
 * time, never a wrong answer.
 */

/** 2^31 - 1, a prime. A hash times the base stays below 2^53, so the arithmetic is exact. */
export const LINK_PATH_HASH_MODULUS = 2_147_483_647;

/** The base is drawn per archive from this range, so no archive can be built to collide. */
export const LINK_PATH_HASH_BASE_MIN = 65_537;
export const LINK_PATH_HASH_BASE_MAX = 1_048_576;

/** `/`, the separator between an entry path's segments. */
export const ARCHIVE_PATH_SEPARATOR_CODE = 0x2f;
