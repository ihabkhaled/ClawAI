'use client';

import { LOCAL_LLAMACPP_PROVIDER } from '@/constants/local-frontier.constants';
import { Permission } from '@/enums';
import { GpuVendor } from '@/enums/gpu-vendor.enum';
import { useIsPasswordChangePending } from '@/hooks/auth/use-is-password-change-pending';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useLocalModelAvailability } from '@/hooks/chat/use-local-model-availability';
import { useHardwareSnapshot } from '@/hooks/local-frontier/use-hardware-snapshot';
import type { GpuBadgeData } from '@/types/gpu-badge.types';
import { classifyGpuVendor } from '@/utilities/gpu-vendor.utility';

export function useGpuBadge(): GpuBadgeData {
  const { can } = usePermissions();
  const canView = can(Permission.ADMIN_SYSTEM_VIEW);
  // The badge renders only for ADMIN_SYSTEM_VIEW, and /llamacpp/hardware is
  // admin-gated too. Fetching it for everyone put a 502/403 on every page a
  // normal user opened (2026-09-23).
  const isPasswordChangePending = useIsPasswordChangePending();
  const mayAsk = canView && !isPasswordChangePending;
  // llamacpp-service does not run everywhere. Ask it only when the server lists one of its models.
  const { availability } = useLocalModelAvailability(mayAsk);
  const runsLlamaCpp =
    availability?.models.some((model) => model.provider === LOCAL_LLAMACPP_PROVIDER) === true;
  const query = useHardwareSnapshot(mayAsk && runsLlamaCpp);
  const hardware = query.data;
  const firstGpu = hardware?.gpus?.[0];

  if (!firstGpu) {
    return { canView, hasGpu: false, vendor: GpuVendor.CPU, model: null, vramGb: null };
  }

  return {
    canView,
    hasGpu: true,
    vendor: classifyGpuVendor(firstGpu.vendor),
    model: firstGpu.model,
    vramGb: firstGpu.vramGb,
  };
}
