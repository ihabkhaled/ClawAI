import { useState } from 'react';

import { DEFAULT_CONNECT_SCOPES } from '../../constants/device.constants';
import type { DeviceScope } from '../../enums';
import type { DeviceApprovalFormState } from '../../types/device-hook.types';

export function useDeviceApprovalFormState(): DeviceApprovalFormState {
  const [deviceName, setDeviceName] = useState<string>('');
  const [selectedScopes, setSelectedScopes] = useState<DeviceScope[]>(DEFAULT_CONNECT_SCOPES);
  return { deviceName, setDeviceName, selectedScopes, setSelectedScopes };
}
