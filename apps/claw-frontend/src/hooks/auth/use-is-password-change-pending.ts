import { useAuthStore } from '@/stores/auth.store';

/**
 * Whether the account must change its password before anything else (ADR-265). Every service
 * refuses it until then, so a background query takes this into its `enabled`.
 */
export function useIsPasswordChangePending(): boolean {
  return useAuthStore((state) => state.user?.mustChangePassword === true);
}
