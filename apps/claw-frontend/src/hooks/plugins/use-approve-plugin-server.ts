import { useMutation } from '@tanstack/react-query';

import { pluginServersRepository } from '@/repositories/plugins/plugin-servers.repository';
import type { ApprovePluginServerVariables } from '@/types/plugin-servers.types';

import { usePluginServersInvalidation } from './use-plugin-servers-invalidation';

/** Approves the tool list the owner just saw, so the server can be used. */
export function useApprovePluginServer() {
  const invalidate = usePluginServersInvalidation();
  return useMutation({
    mutationFn: ({ id, toolsHash }: ApprovePluginServerVariables) =>
      pluginServersRepository.approveChanges(id, toolsHash),
    onSuccess: invalidate,
  });
}
