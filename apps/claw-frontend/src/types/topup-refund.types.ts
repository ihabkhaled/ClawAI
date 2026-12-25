import type { AutomaticRefundState } from '@/enums/automatic-refund-state.enum';

import type { TranslateFunction } from './i18n.types';
import type { PaginationMeta } from './pagination.types';

/** One bought-credit payment on the Refunds page; money is in the payment's minor units. */
export type AdminTopupTransaction = {
  id: string;
  userId: string;
  gateway: string;
  currency: string;
  capturedAt: string;
  paidAmountMinor: number;
  refundedAmountMinor: number;
  pendingAmountMinor: number;
  remainingAmountMinor: number;
  /** Null when the server could not read the balance: never shown as zero. */
  unspentAmountMinor: number | null;
  refundableAmountMinor: number | null;
  automaticRefund: AutomaticRefundState | null;
};

export type AdminTopupTransactionPage = {
  data: AdminTopupTransaction[];
  meta: PaginationMeta;
};

export type UseAdminTopupRefundsResult = {
  locale: string;
  transactions: AdminTopupTransaction[];
  total: number;
  totalPages: number;
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  retry: () => void;
  t: TranslateFunction;
};

export type TopupRefundCardProps = {
  locale: string;
  transaction: AdminTopupTransaction;
  t: TranslateFunction;
};
