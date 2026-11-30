import type { TranslateFunction } from '@/types/i18n.types';

export type AdminUsageLookupLine = {
  id: string;
  label: string;
  value: string;
};

export type AdminUsageLookupSection = {
  id: string;
  title: string;
  rows: string[];
};

export type AdminUsageLookupResult = {
  lines: AdminUsageLookupLine[];
  sections: AdminUsageLookupSection[];
  /** Set when the account service could not name the plan: plan numbers are then unknown. */
  isPlanUnknown: boolean;
};

export type UseAdminUsageLookupResult = {
  t: TranslateFunction;
  userIdText: string;
  setUserIdText: (value: string) => void;
  canSearch: boolean;
  isInvalid: boolean;
  search: () => void;
  isLoading: boolean;
  isError: boolean;
  result: AdminUsageLookupResult | null;
};

export type AdminUsageLookupViewProps = {
  idPrefix: string;
  lookup: UseAdminUsageLookupResult;
};
