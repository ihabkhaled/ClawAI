/** Documents read and changed per round trip. */
export const ACCOUNT_DELETION_BATCH_SIZE = 500;

/** Hard stop for every drain loop. Hitting it throws, so the broker retries instead of leaving rows. */
export const ACCOUNT_DELETION_MAX_ITERATIONS = 2000;

/** Prefix of the one-way placeholder that replaces the user id on rows that are kept. */
export const ACCOUNT_DELETION_PLACEHOLDER_PREFIX = 'deleted-user-';

/** Hex characters of the event-id digest kept in the placeholder (128 bits). */
export const ACCOUNT_DELETION_PLACEHOLDER_LENGTH = 32;

/** Detail keys that name another account (the target of an action, the person who approved it). */
export const AUDIT_USER_REFERENCE_KEYS = [
  'targetUserId',
  'approverUserId',
  'reviewerUserId',
  'cancelledByUserId',
  'revokedByUserId',
  'deletedBy',
  'downloadedBy',
] as const;

/**
 * Detail keys (compared lower-case) that identify the person or carry what they typed. They are
 * removed from the rows the person acted in; the action, the time and the other facts stay.
 */
export const AUDIT_IDENTIFYING_DETAIL_KEYS: ReadonlySet<string> = new Set([
  'email',
  'ip',
  'ipaddress',
  'useragent',
  'hostname',
  'name',
  'firstname',
  'lastname',
  'fullname',
  'phone',
  'address',
  'filename',
  'parentfilename',
  'contentpreview',
  'resultsummary',
  'reason',
  'note',
  'errormessage',
  'rollbackerror',
  'endpointhint',
  'sessionid',
  'deviceid',
  'filters',
  'url',
  'title',
  'subject',
  'text',
  'message',
  'content',
  'prompt',
  'threadid',
  'messageid',
  'memoryid',
]);

/** How deep a details object is walked for identifying keys and user ids. */
export const AUDIT_DETAILS_MAX_DEPTH = 6;
