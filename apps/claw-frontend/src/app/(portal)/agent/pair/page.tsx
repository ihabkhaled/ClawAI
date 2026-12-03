'use client';

import { ConnectDeviceView } from '@/components/agent/connect/connect-device-view';
import { usePairDevicePage } from '@/hooks/agent/use-pair-device-page';

export default function PairDevicePage(): React.ReactElement {
  return <ConnectDeviceView page={usePairDevicePage()} confirmCode />;
}
