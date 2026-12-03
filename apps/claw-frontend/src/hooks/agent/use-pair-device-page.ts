import { useSearchParams } from 'next/navigation';

import type { MutationStatus } from '../../enums';
import type { UseConnectDevicePageResult } from '../../types/device-hook.types';
import { normalizeDeviceUserCode } from '../../utilities/device-user-code.utility';

import { useDeviceApprovalFormState } from './use-device-approval-form-state';
import { useApproveDeviceCode, useDenyDeviceCode } from './use-pairing-mutations';

/**
 * The page the headless sign-in links to: `/agent/pair?code=ABCD-EFGH`. `pairingCode` holds that user code,
 * or null (the expired state) when the link's value is not shaped like one.
 */
export function usePairDevicePage(): UseConnectDevicePageResult {
  const params = useSearchParams();
  const userCode = normalizeDeviceUserCode(params.get('code'));
  const form = useDeviceApprovalFormState();
  const approveMutation = useApproveDeviceCode();
  const denyMutation = useDenyDeviceCode();
  const approve = async (): Promise<void> => {
    if (userCode === null) {
      return;
    }
    const name = form.deviceName.trim();
    await approveMutation.mutateAsync({
      userCode,
      scopes: form.selectedScopes,
      deviceName: name.length > 0 ? name : undefined,
    });
  };
  const deny = async (): Promise<void> => {
    if (userCode === null) {
      return;
    }
    await denyMutation.mutateAsync(userCode);
  };
  return {
    pairingCode: userCode,
    ...form,
    approve,
    deny,
    approveStatus: approveMutation.status as MutationStatus,
    approveError: approveMutation.error,
    denyStatus: denyMutation.status as MutationStatus,
    approvedDeviceId: approveMutation.data?.deviceId ?? null,
  };
}
