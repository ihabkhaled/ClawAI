import { apiClient } from '@/services/shared/api-client';
import type { UserAbuseView } from '@/types/admin-abuse.types';

/**
 * One account's abuse standing: its automatic suspensions, stored signal buckets and the two
 * flags that never suspend (auth-service `GET /admin/users/:userId/abuse`, ADMIN role +
 * ADMIN_USERS_MANAGE, the permission that gates the users page). Counts and ids only.
 */
export const userAbuseRepository = {
  async getAbuse(userId: string): Promise<UserAbuseView> {
    const response = await apiClient.get<UserAbuseView>(
      `/admin/users/${encodeURIComponent(userId)}/abuse`,
    );
    return response.data;
  },
};
