import { useSearchParams } from 'next/navigation';

import type { MutationStatus } from '../../enums';
import type { UseConnectDevicePageResult } from '../../types/device-hook.types';

import { useDeviceApprovalFormState } from './use-device-approval-form-state';
import { useApprovePairing, useDenyPairing } from './use-pairing-mutations';

export function useConnectDevicePage(): UseConnectDevicePageResult {
  const params = useSearchParams();
  const pairingCode = params.get('pairingCode') ?? null;
  const form = useDeviceApprovalFormState();
  const approveMutation = useApprovePairing();
  const denyMutation = useDenyPairing();
  const approve = async (): Promise<void> => {
    if (pairingCode === null) {
      return;
    }
    const name = form.deviceName.trim();
    await approveMutation.mutateAsync({
      pairingCode,
      scopes: form.selectedScopes,
      deviceName: name.length > 0 ? name : undefined,
    });
  };
  const deny = async (): Promise<void> => {
    if (pairingCode === null) {
      return;
    }
    await denyMutation.mutateAsync(pairingCode);
  };
  return {
    pairingCode,
    ...form,
    approve,
    deny,
    approveStatus: approveMutation.status as MutationStatus,
    approveError: approveMutation.error,
    denyStatus: denyMutation.status as MutationStatus,
    approvedDeviceId: approveMutation.data?.deviceId ?? null,
  };
}
