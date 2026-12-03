/**
 * `retentionExpiresAt` of a row whose removal was asked for. Written BEFORE anything is removed, so no
 * archive entry can be linked to the row any more, and a removal that stops half way (disk error,
 * restart) is finished by the daily retention sweep.
 */
export const REMOVAL_REQUESTED_EXPIRY = new Date(0);
