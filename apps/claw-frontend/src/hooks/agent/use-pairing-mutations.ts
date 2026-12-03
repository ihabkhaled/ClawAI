import { useMutation, useQueryClient } from '@tanstack/react-query';

import {
  approveDeviceCode,
  approvePairing,
  denyDeviceCode,
  denyPairing,
} from '../../repositories/agent/pairing.repository';
import { queryKeys } from '../../repositories/shared/query-keys';
import type { ApproveDeviceCodeRequest, ApprovePairingRequest } from '../../types/agent.types';

export function useApprovePairing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dto: ApprovePairingRequest) => approvePairing(dto),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.devices.all });
    },
  });
}

export function useDenyPairing() {
  return useMutation({
    mutationFn: (pairingCode: string) => denyPairing({ pairingCode }),
  });
}

export function useApproveDeviceCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dto: ApproveDeviceCodeRequest) => approveDeviceCode(dto),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.devices.all });
    },
  });
}

export function useDenyDeviceCode() {
  return useMutation({
    mutationFn: (userCode: string) => denyDeviceCode(userCode),
  });
}
