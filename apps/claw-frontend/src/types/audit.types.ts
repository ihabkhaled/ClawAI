import type { ClientSurface } from '@claw/shared-types';

import type { AuditAction, AuditSeverity } from '@/enums';
import type { EmailVerificationFilter } from '@/enums/email-verification-filter.enum';
import type { PresenceFilter } from '@/enums/presence-filter.enum';
import type { PresenceState } from '@/enums/presence-state.enum';
import type { ClientPresence } from '@/types/client-surface.types';

export interface AuditLog {
  _id: string;
  userId: string;
  action: string;
  entityType?: string;
  entityId?: string;
  severity: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  createdAt: string;
}

export interface UsageEntry {
  _id: string;
  userId: string;
  resourceType: string;
  action: string;
  quantity: number;
  unit?: string;
  context?: string;
  estimated?: boolean;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface AggregationResult {
  _id: string;
  count: number;
}

export interface AuditStats {
  byAction: AggregationResult[];
  bySeverity: AggregationResult[];
  total: number;
}

export interface ProviderAggregation {
  provider: string;
  count: number;
  totalTokens: number;
}

export interface ModelAggregation {
  model: string;
  count: number;
  totalTokens: number;
}

export interface UsageSummary {
  byProvider: ProviderAggregation[];
  byModel: ModelAggregation[];
  totalRequests: number;
}

export interface CostSummary {
  totalTokens: number;
  totalRequests: number;
  estimatedCost: number;
}

export interface LatencySummary {
  avgLatency: number;
  p50Latency: number;
  p95Latency: number;
  totalRequests: number;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AuditListResponse {
  data: AuditLog[];
  meta: PaginationMeta;
}

export interface UsageListResponse {
  data: UsageEntry[];
  meta: PaginationMeta;
}

export interface AuditListParams {
  page?: number;
  limit?: number;
  action?: AuditAction;
  severity?: AuditSeverity;
  entityType?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
}

export interface UsageListParams {
  page?: number;
  limit?: number;
  provider?: string;
  model?: string;
  context?: string;
  startDate?: string;
  endDate?: string;
}

export interface AdminUser {
  id: string;
  email: string;
  username: string;
  role: string;
  /** The assigned role row. It differs from `role` for a custom role (enum USER). */
  roleId: string | null;
  status: string;
  createdAt: string;
  activePlanId: string | null;
  isSuperAdmin: boolean;
  emailVerifiedAt: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  // Personal data the server sends to administrators only (ADR-200).
  registrationIp: string | null;
  registrationCountryCode: string | null;
  lastSeenAt: string | null;
  presence: PresenceState;
  /** Apps online right now, and every app seen with its last time (admin-only). */
  onlineClients: ClientSurface[];
  clientPresence: ClientPresence[];
  // Effective ban state: an expired timed ban reads as not banned.
  isBanned: boolean;
  banPermanent: boolean;
  bannedAt: string | null;
  bannedUntil: string | null;
  banReason: string | null;
  bannedByUserId: string | null;
  mustChangePassword: boolean;
}

export interface AdminUserQuery {
  page: number;
  limit: number;
  search?: string;
  role?: string;
  status?: string;
  planId?: string;
  verification?: EmailVerificationFilter;
  presence?: PresenceFilter;
  /** Only accounts online on this app now. */
  client?: ClientSurface;
}

export interface AdminUsersResponse {
  data: AdminUser[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}
