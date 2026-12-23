// invariant(security): bounds of the request shape, enforced before any read.
export const FILE_MANAGE_QUERY_MAX_CHARS = 200;
// invariant(security): the registry maximum of `file.manage.deleteMaxFiles`; the DTO never takes more.
export const FILE_MANAGE_IDS_HARD_MAX = 100;
// invariant(security): an id longer than this is not one of ours.
export const FILE_MANAGE_ID_MAX_CHARS = 100;
// invariant(protocol): a confirmation token is 32 random bytes as base64url.
export const FILE_MANAGE_TOKEN_BYTES = 32;
export const FILE_MANAGE_TOKEN_MAX_CHARS = 64;
export const FILE_MANAGE_CONFIRM_KEY_PREFIX = 'file:manage:delete:';
// invariant(security): archives nest a few levels; the count of what goes with a file stops here.
export const FILE_MANAGE_DESCENDANT_MAX_DEPTH = 10;
