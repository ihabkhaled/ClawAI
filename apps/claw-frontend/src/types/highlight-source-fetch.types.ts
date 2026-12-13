import type {
  HighlightAdminSourceFetchTestResult,
  HighlightAdminSourceFetchView,
  HighlightSourceFetchQuality,
} from '@claw/shared-types';

import type { TranslateFunction } from '@/types';

/** The settings as the admin edits them: the numbers stay text until they are checked. */
export type HighlightSourceFetchForm = {
  enabled: boolean;
  quality: HighlightSourceFetchQuality;
  maxAttemptsPerJob: string;
  maxCallsPerDay: string;
  requestTimeoutSeconds: string;
};

/** The fields typed as text: the three numbers. */
export type HighlightSourceFetchNumberKey = {
  [Key in keyof HighlightSourceFetchForm]: HighlightSourceFetchForm[Key] extends string
    ? Key
    : never;
}[keyof HighlightSourceFetchForm];

/** Why the server would refuse a number: a translation key and its values. */
export type HighlightSourceFetchProblem = { messageKey: string; params: Record<string, string> };

export type HighlightSourceFetchProblems = Record<
  HighlightSourceFetchNumberKey,
  HighlightSourceFetchProblem | null
>;

export type UseAdminHighlightSourceFetchResult = {
  view: HighlightAdminSourceFetchView | null;
  isLoading: boolean;
  isError: boolean;
  form: HighlightSourceFetchForm;
  problems: HighlightSourceFetchProblems;
  /** What the admin typed. Never filled from the server, cleared after a save. */
  apiToken: string;
  /** The stored token will be removed on save. */
  isRemovingToken: boolean;
  /** No token can be stored while the server has no encryption key. */
  isLocked: boolean;
  /** The quality that is really used: the chosen one, never above the policy's source height. */
  qualityInForce: number;
  canSave: boolean;
  isSaving: boolean;
  canTest: boolean;
  isTesting: boolean;
  testResult: HighlightAdminSourceFetchTestResult | null;
  testFailed: boolean;
  setEnabled: (value: boolean) => void;
  setQuality: (value: HighlightSourceFetchQuality) => void;
  setNumber: (key: HighlightSourceFetchNumberKey, value: string) => void;
  setApiToken: (value: string) => void;
  toggleRemoveToken: () => void;
  save: () => void;
  test: () => void;
};

export type AdminHighlightSourceFetchProps = {
  sourceFetch: UseAdminHighlightSourceFetchResult;
  t: TranslateFunction;
};
