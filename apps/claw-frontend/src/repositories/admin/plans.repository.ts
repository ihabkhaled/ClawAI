import { apiClient } from '@/services/shared/api-client';
import type {
  AddTrialDaysResult,
  CreatePlanRequest,
  PlanUserIds,
  PlanRetirementResult,
  PlanView,
  ReorderPlansRequest,
  UpdatePlanModelAccessRequest,
  UpdatePlanRequest,
} from '@/types';
import type {
  AdminPlanIntervalPricing,
  AdminPlanPriceVersion,
  PriceNoticeStatus,
  PublishAdminPlanPriceRequest,
  SetAdminPlanIntervalDiscountsRequest,
} from '@/types/admin-plan-price.types';
import { withValidCostLimit } from '@/utilities/plan-terms.utility';

const PLANS_BASE = '/admin/plans';

export const plansRepository = {
  async list(): Promise<PlanView[]> {
    const response = await apiClient.get<PlanView[]>(PLANS_BASE);
    return response.data.map((plan) => withValidCostLimit(plan));
  },

  async get(id: string): Promise<PlanView> {
    const response = await apiClient.get<PlanView>(`${PLANS_BASE}/${encodeURIComponent(id)}`);
    return withValidCostLimit(response.data);
  },

  async priceNoticeStatus(): Promise<PriceNoticeStatus> {
    const response = await apiClient.get<PriceNoticeStatus>(
      `${PLANS_BASE}/price-change-notice/status`,
    );
    return response.data;
  },

  async create(payload: CreatePlanRequest): Promise<PlanView> {
    const response = await apiClient.post<PlanView>(PLANS_BASE, payload);
    return response.data;
  },

  async update(id: string, payload: UpdatePlanRequest): Promise<PlanView> {
    const response = await apiClient.patch<PlanView>(
      `${PLANS_BASE}/${encodeURIComponent(id)}`,
      payload,
    );
    return response.data;
  },

  async activate(id: string): Promise<PlanView> {
    const response = await apiClient.post<PlanView>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/activate`,
    );
    return response.data;
  },

  async deactivate(id: string): Promise<PlanView> {
    const response = await apiClient.post<PlanView>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/deactivate`,
    );
    return response.data;
  },

  async retire(id: string): Promise<PlanRetirementResult> {
    const response = await apiClient.delete<PlanRetirementResult>(
      `${PLANS_BASE}/${encodeURIComponent(id)}`,
    );
    return response.data;
  },

  async setDefault(id: string): Promise<PlanView> {
    const response = await apiClient.post<PlanView>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/set-default`,
    );
    return response.data;
  },

  /**
   * Moves the "Most popular" badge on the public pricing page.
   *
   * Separate from setDefault, which decides the plan a new signup is granted.
   * One endpoint used to do both, so the badge always followed the signup plan.
   */
  async setPopular(id: string): Promise<PlanView> {
    const response = await apiClient.post<PlanView>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/set-popular`,
    );
    return response.data;
  },

  async reorder(payload: ReorderPlansRequest): Promise<PlanView[]> {
    const response = await apiClient.post<PlanView[]>(`${PLANS_BASE}/reorder`, payload);
    return response.data;
  },

  async updateModelAccess(id: string, payload: UpdatePlanModelAccessRequest): Promise<PlanView> {
    const response = await apiClient.put<PlanView>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/model-access`,
      payload,
    );
    return response.data;
  },

  async listUsers(id: string): Promise<PlanUserIds> {
    const response = await apiClient.get<PlanUserIds>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/users`,
    );
    return response.data;
  },

  async assignUser(
    userId: string,
    planId: string,
    durationMonths: number,
    grantReason: string,
  ): Promise<PlanView> {
    const response = await apiClient.post<PlanView>(
      `${PLANS_BASE}/users/${encodeURIComponent(userId)}/assign`,
      { planId, durationMonths, grantReason },
    );
    return response.data;
  },

  /** Admin grant measured in days — the only unit a trial plan grant uses. */
  async assignUserForDays(
    userId: string,
    planId: string,
    durationDays: number,
    grantReason: string,
  ): Promise<PlanView> {
    const response = await apiClient.post<PlanView>(
      `${PLANS_BASE}/users/${encodeURIComponent(userId)}/assign`,
      { planId, durationDays, grantReason },
    );
    return response.data;
  },

  async addTrialDays(userId: string, days: number, reason: string): Promise<AddTrialDaysResult> {
    const response = await apiClient.post<AddTrialDaysResult>(
      `${PLANS_BASE}/users/${encodeURIComponent(userId)}/trial-days`,
      { days, reason },
    );
    return response.data;
  },

  async listPriceVersions(id: string): Promise<AdminPlanPriceVersion[]> {
    const response = await apiClient.get<AdminPlanPriceVersion[]>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/price-versions`,
    );
    return response.data;
  },

  async getIntervalPricing(id: string): Promise<AdminPlanIntervalPricing> {
    const response = await apiClient.get<AdminPlanIntervalPricing>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/interval-pricing`,
    );
    return response.data;
  },

  async setIntervalDiscounts(
    id: string,
    payload: SetAdminPlanIntervalDiscountsRequest,
  ): Promise<AdminPlanIntervalPricing> {
    const response = await apiClient.put<AdminPlanIntervalPricing>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/interval-discounts`,
      payload,
    );
    return response.data;
  },

  async publishPrice(
    id: string,
    payload: PublishAdminPlanPriceRequest,
  ): Promise<AdminPlanPriceVersion> {
    const response = await apiClient.post<AdminPlanPriceVersion>(
      `${PLANS_BASE}/${encodeURIComponent(id)}/price-versions`,
      payload,
    );
    return response.data;
  },
};
