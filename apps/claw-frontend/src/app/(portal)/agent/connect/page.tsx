'use client';

import { ConnectDeviceView } from '@/components/agent/connect/connect-device-view';
import { useConnectDevicePage } from '@/hooks/agent/use-connect-device-page';

export default function ConnectDevicePage(): React.ReactElement {
  return <ConnectDeviceView page={useConnectDevicePage()} />;
}
