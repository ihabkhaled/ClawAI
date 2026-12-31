/**
 * How many files one request may carry.
 *
 * Ten, matching the limit Compare and normal chat already enforce inline. It
 * lives here so the seven labs that are gaining attachments cannot each pick
 * their own number, which is how Compare and chat came to state the same rule
 * in two places.
 */
export const MAX_ATTACHMENTS_PER_REQUEST = 10;

/** A send named a file that is missing or somebody else's: one answer for both. */
export const ATTACHMENT_NOT_FOUND_CODE = 'ATTACHMENT_NOT_FOUND';
export const ATTACHMENT_NOT_FOUND_MESSAGE =
  'An attached file is not available. Remove it, attach it again and resend.';
