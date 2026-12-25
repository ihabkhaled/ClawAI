import type { GatewayRefundState } from '@/enums/gateway-refund-state.enum';
import { apiClient } from '@/services/shared/api-client';
import type {
  AdminRefundableTransaction,
  AdminRefundView,
  AdminTopupTransactionPage,
  CreateAdminRefundRequest,
} from '@/types';
import type { RefundResolutionRequest } from '@/types/refund-resolution.types';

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

  async getGatewayState(refundId: string): Promise<{ state: GatewayRefundState }> {
    const response = await apiClient.get<{ state: GatewayRefundState }>(
      `${REFUNDS_BASE}/${refundId}/gateway-state`,
    );
    return response.data;
  },

  async resolve(refundId: string, input: RefundResolutionRequest): Promise<void> {
    await apiClient.post(`${REFUNDS_BASE}/${refundId}/resolution`, input);
  },

  async create(input: CreateAdminRefundRequest): Promise<AdminRefundView> {
    const response = await apiClient.post<AdminRefundView>(REFUNDS_BASE, input);
    return response.data;
  },
};
