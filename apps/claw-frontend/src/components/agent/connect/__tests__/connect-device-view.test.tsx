import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ConnectDeviceView } from '@/components/agent/connect/connect-device-view';
import { MutationStatus } from '@/enums';
import type { UseConnectDevicePageResult } from '@/types/device-hook.types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/components/agent/connect/pairing-approval-card', () => ({
  PairingApprovalCard: () => <div data-testid="approval-card" />,
}));

function page(pairingCode: string | null): UseConnectDevicePageResult {
  return {
    pairingCode,
    deviceName: '',
    setDeviceName: vi.fn(),
    selectedScopes: [],
    setSelectedScopes: vi.fn(),
    approve: vi.fn(),
    deny: vi.fn(),
    approveStatus: MutationStatus.IDLE,
    approveError: null,
    denyStatus: MutationStatus.IDLE,
    approvedDeviceId: null,
  } as UseConnectDevicePageResult;
}

describe('ConnectDeviceView', () => {
  it('shows the confirmation code left-to-right and breakable so it cannot widen the page', () => {
    render(<ConnectDeviceView page={page('ABCD-EFGH')} confirmCode />);
    const code = screen.getByText('ABCD-EFGH');
    expect(code).toHaveAttribute('dir', 'ltr');
    expect(code.className).toContain('break-all');
  });

  it('shows the expired state, not a code, when there is no valid code', () => {
    render(<ConnectDeviceView page={page(null)} confirmCode />);
    expect(screen.queryByTestId('approval-card')).toBeNull();
    expect(screen.queryByText('agent.connect.codeConfirm')).toBeNull();
  });
});
