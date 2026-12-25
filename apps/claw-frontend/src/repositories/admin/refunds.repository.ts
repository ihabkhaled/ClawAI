import { apiClient } from '@/services/shared/api-client';
import type {
  AdminRefundableTransaction,
  AdminRefundView,
  AdminTopupTransactionPage,
  CreateAdminRefundRequest,
} from '@/types';

const REFUNDS_BASE = '/admin/billing/refunds';

export const refundsRepository = {
  async listRefundableTransactions(): Promise<AdminRefundableTransaction[]> {
    const response = await apiClient.get<AdminRefundableTransaction[]>(
      `${REFUNDS_BASE}/refundable-transactions`,
    );
    return response.data;
  },

  async listTopupTransactions(page: number, limit: number): Promise<AdminTopupTransactionPage> {
    const response = await apiClient.get<AdminTopupTransactionPage>(
      `${REFUNDS_BASE}/topup-transactions`,
      { page: String(page), limit: String(limit) },
    );
    return response.data;
  },

  async create(input: CreateAdminRefundRequest): Promise<AdminRefundView> {
    const response = await apiClient.post<AdminRefundView>(REFUNDS_BASE, input);
    return response.data;
  },
};
