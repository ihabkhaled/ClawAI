/**
 * The server-owned figures a refused registry-setting write carries (rule 76): the bounds the value broke and the
 * current version on a stale write. Numbers or decimal text (a bigint setting travels as text).
 */
export type SettingsErrorDetails = {
  min?: number | string | null;
  max?: number | string | null;
  currentVersion?: number;
};

/** The four figures a Deep research consent (409) or refusal (402) carries so the page can show the price. */
export type DeepRefusalDetails = {
  priceMicroUsd?: number;
  used?: number;
  limit?: number | null;
  creditAvailableMicroUsd?: number;
};

export type ErrorResponseBody = SettingsErrorDetails &
  DeepRefusalDetails & {
    statusCode: number;
    message: string;
    code?: string;
    errors?: unknown[];
    timestamp: string;
  };
