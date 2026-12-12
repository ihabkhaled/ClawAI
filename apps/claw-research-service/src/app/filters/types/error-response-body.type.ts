/**
 * The server-owned figures a refused registry-setting write carries (rule 76): the bounds the value broke and the
 * current version on a stale write. Numbers or decimal text (a bigint setting travels as text).
 */
export type SettingsErrorDetails = {
  min?: number | string | null;
  max?: number | string | null;
  currentVersion?: number;
};

export type ErrorResponseBody = SettingsErrorDetails & {
  statusCode: number;
  message: string;
  code?: string;
  errors?: unknown[];
  timestamp: string;
};
