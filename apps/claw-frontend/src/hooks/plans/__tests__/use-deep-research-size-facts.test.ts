import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDeepResearchSizeFacts } from '@/hooks/plans/use-deep-research-size-facts';

const mockSettings = vi.fn();

vi.mock('@/hooks/admin/use-registry-settings', () => ({
  useRegistrySettings: (...args: unknown[]) => mockSettings(...args),
}));

describe('useDeepResearchSizeFacts', () => {
  beforeEach(() => {
    mockSettings.mockReset();
  });

  it('reads the research scope and turns its settings into the two sizes', () => {
    mockSettings.mockReturnValue({
      items: [
        { key: 'research.deepAdmission.standardMaxQueries', value: 300 },
        { key: 'research.deepAdmission.standardMaxPages', value: 300 },
        { key: 'research.deepAdmission.standardMaxMinutes', value: 60 },
      ],
    });

    const { result } = renderHook(() => useDeepResearchSizeFacts(true));

    expect(mockSettings).toHaveBeenCalledWith('research', true);
    expect(result.current?.STANDARD).toEqual({ searches: 300, pages: 300, minutes: 60 });
    expect(result.current?.LARGE).toBeNull();
  });

  it('is null while nothing is loaded or the viewer may not read the settings', () => {
    mockSettings.mockReturnValue({ items: [] });

    expect(renderHook(() => useDeepResearchSizeFacts(false)).result.current).toBeNull();
    expect(mockSettings).toHaveBeenCalledWith('research', false);
  });
});
