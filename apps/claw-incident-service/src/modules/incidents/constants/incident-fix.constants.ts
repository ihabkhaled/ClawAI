// invariant(security): a claim token is 32 random bytes written as hex; the shape is part of the runner contract
export const INCIDENT_FIX_TOKEN_BYTES = 32;
export const INCIDENT_FIX_TOKEN_PATTERN = /^[\da-f]{64}$/u;
// invariant(security): bounds of what a runner may store; the summary column is exactly this wide
export const INCIDENT_FIX_SUMMARY_MAX_LENGTH = 4000;
// invariant(security): a runner may name at most this many changed files; it bounds an untrusted request body
export const INCIDENT_FIX_FILES_MAX = 50;
/** The characters of a relative path: no drive colon and no backslash. The DTO also refuses `/x` and `..`. */
export const INCIDENT_FIX_FILE_PATTERN = /^[\w.@()[\]/-]{1,200}$/u;
/** The `actorId` of audit rows written for the runner, which is not a user. */
export const INCIDENT_FIX_RUNNER_ACTOR = 'heal-runner';
