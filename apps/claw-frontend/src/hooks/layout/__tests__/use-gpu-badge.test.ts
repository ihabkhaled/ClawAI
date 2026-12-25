import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useGpuBadge } from '@/hooks/layout/use-gpu-badge';

const useHardwareSnapshot = vi.fn();
let canView = false;
let models: Array<{ provider: string; model: string }> = [];
const useLocalModelAvailability = vi.fn();

vi.mock('@/hooks/local-frontier/use-hardware-snapshot', () => ({
  useHardwareSnapshot: (enabled: boolean) => useHardwareSnapshot(enabled),
}));
vi.mock('@/hooks/chat/use-local-model-availability', () => ({
  useLocalModelAvailability: (enabled: boolean) => {
    useLocalModelAvailability(enabled);
    return { availability: { privacyFirstAvailable: false, models }, isLoading: false };
  },
}));
vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({ can: () => canView }),
}));

describe('useGpuBadge', () => {
  beforeEach(() => {
    useHardwareSnapshot.mockReset();
    useHardwareSnapshot.mockReturnValue({ data: undefined });
    useLocalModelAvailability.mockReset();
    models = [{ provider: 'local-llamacpp', model: 'qwen:7b' }];
  });

  // A normal user used to fetch the admin-only /llamacpp/hardware on every
  // page and see a 502/403 in the network tab for a badge they never see.
  it('does not fetch hardware for a user who cannot view the badge', () => {
    canView = false;

    renderHook(() => useGpuBadge());

    expect(useHardwareSnapshot).toHaveBeenCalledWith(false);
  });

  it('fetches hardware for a user who can view the badge', () => {
    canView = true;

    renderHook(() => useGpuBadge());

    expect(useHardwareSnapshot).toHaveBeenCalledWith(true);
  });

  // A server with no llama.cpp answered every admin page with a 502.
  it('does not ask for hardware where no llama.cpp model is available', () => {
    canView = true;
    models = [{ provider: 'local-ollama', model: 'llama3:8b' }];

    renderHook(() => useGpuBadge());

    expect(useHardwareSnapshot).toHaveBeenCalledWith(false);
    expect(useHardwareSnapshot).not.toHaveBeenCalledWith(true);
  });

  it('does not ask about local models for a user who cannot view the badge', () => {
    canView = false;

    renderHook(() => useGpuBadge());

    expect(useLocalModelAvailability).toHaveBeenCalledWith(false);
  });
});
