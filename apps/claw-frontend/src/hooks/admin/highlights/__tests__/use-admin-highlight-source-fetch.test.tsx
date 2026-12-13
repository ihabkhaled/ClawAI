import { HighlightSourceFetchTestStatus } from '@claw/shared-types';
import type { HighlightAdminSourceFetchView } from '@claw/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useAdminHighlightSourceFetch } from '@/hooks/admin/highlights/use-admin-highlight-source-fetch';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';
import { showToast } from '@/utilities/toast.utility';

const VIEW: HighlightAdminSourceFetchView = {
  enabled: false,
  hasToken: true,
  encryptionReady: true,
  quality: 720,
  maxAttemptsPerJob: 2,
  maxCallsPerDay: 300,
  requestTimeoutSeconds: 120,
  callsToday: 7,
  maxSourceHeight: 480,
  updatedAt: null,
};

vi.mock('@/repositories/highlights/highlight-admin.repository', () => ({
  highlightAdminRepository: {
    getSourceFetch: vi.fn(),
    saveSourceFetch: vi.fn(async () => {}),
    testSourceFetch: vi.fn(),
  },
}));
vi.mock('@/utilities/toast.utility', () => ({
  showToast: { success: vi.fn(), error: vi.fn() },
}));

async function mountHook(view: HighlightAdminSourceFetchView = VIEW) {
  vi.mocked(highlightAdminRepository.getSourceFetch).mockResolvedValue(view);
  const hook = renderHook(() => useAdminHighlightSourceFetch(englishT), {
    wrapper: createHighlightWrapper(),
  });
  await waitFor(() => expect(hook.result.current.view).not.toBeNull());
  return hook;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('paid fetch settings: reading', () => {
  it('starts from the stored view and never from a token', async () => {
    const { result } = await mountHook();

    expect(result.current.form).toEqual({
      enabled: false,
      quality: 720,
      maxAttemptsPerJob: '2',
      maxCallsPerDay: '300',
      requestTimeoutSeconds: '120',
    });
    expect(result.current.apiToken).toBe('');
    expect(result.current.isLocked).toBe(false);
  });

  it('never uses a quality above the policy source height', async () => {
    const { result } = await mountHook();

    expect(result.current.qualityInForce).toBe(480);
  });

  it('is locked while the server has no encryption key', async () => {
    const { result } = await mountHook({ ...VIEW, encryptionReady: false });

    expect(result.current.isLocked).toBe(true);
    expect(result.current.canSave).toBe(false);
    expect(result.current.canTest).toBe(false);
  });
});

describe('paid fetch settings: saving', () => {
  it('keeps the stored token when none is typed', async () => {
    const { result } = await mountHook();

    act(() => {
      result.current.setEnabled(true);
      result.current.setQuality(360);
    });
    act(() => result.current.save());

    await waitFor(() =>
      expect(highlightAdminRepository.saveSourceFetch).toHaveBeenCalledWith({
        enabled: true,
        quality: 360,
        maxAttemptsPerJob: 2,
        maxCallsPerDay: 300,
        requestTimeoutSeconds: 120,
      }),
    );
  });

  it('sends a typed token without its whitespace, then clears the field', async () => {
    const { result } = await mountHook();

    act(() => result.current.setApiToken('  new-value \n'));
    act(() => result.current.save());

    await waitFor(() =>
      expect(highlightAdminRepository.saveSourceFetch).toHaveBeenCalledWith(
        expect.objectContaining({ apiToken: 'new-value' }),
      ),
    );
    await waitFor(() => expect(result.current.apiToken).toBe(''));
    expect(showToast.success).toHaveBeenCalled();
  });

  it('removes the stored token only when asked, and never together with a typed one', async () => {
    const { result } = await mountHook();

    act(() => result.current.setApiToken('typed'));
    act(() => result.current.toggleRemoveToken());
    expect(result.current.apiToken).toBe('');
    expect(result.current.isRemovingToken).toBe(true);

    act(() => result.current.setApiToken('typed again'));
    expect(result.current.isRemovingToken).toBe(false);

    act(() => result.current.toggleRemoveToken());
    act(() => result.current.save());

    await waitFor(() => expect(highlightAdminRepository.saveSourceFetch).toHaveBeenCalledTimes(1));
    const sent = vi.mocked(highlightAdminRepository.saveSourceFetch).mock.calls[0]?.[0];
    expect(sent?.clearToken).toBe(true);
    expect(sent).not.toHaveProperty('apiToken');
    await waitFor(() => expect(result.current.isRemovingToken).toBe(false));
  });

  it.each([
    ['maxAttemptsPerJob', '0'],
    ['maxAttemptsPerJob', '6'],
    ['maxCallsPerDay', '100001'],
    ['maxCallsPerDay', '-1'],
    ['requestTimeoutSeconds', '29'],
    ['requestTimeoutSeconds', '301'],
    ['requestTimeoutSeconds', '1.5'],
    ['maxCallsPerDay', ''],
  ] as const)('refuses %s = "%s" before it reaches the server', async (key, value) => {
    const { result } = await mountHook();

    act(() => result.current.setNumber(key, value));

    expect(result.current.problems[key]?.messageKey).toBe('highlights.admin.outOfRange');
    expect(result.current.canSave).toBe(false);
    act(() => result.current.save());
    expect(highlightAdminRepository.saveSourceFetch).not.toHaveBeenCalled();
  });

  it('accepts the bounds themselves', async () => {
    const { result } = await mountHook();

    act(() => {
      result.current.setNumber('maxAttemptsPerJob', '5');
      result.current.setNumber('maxCallsPerDay', '0');
      result.current.setNumber('requestTimeoutSeconds', '30');
    });

    expect(result.current.canSave).toBe(true);
  });

  it('shows the server refusal as a toast and keeps what was typed', async () => {
    vi.mocked(highlightAdminRepository.saveSourceFetch).mockRejectedValueOnce(
      Object.assign(new Error('refused'), { code: 'HIGHLIGHT_SETTINGS_INVALID' }),
    );
    const { result } = await mountHook();

    act(() => result.current.setEnabled(true));
    act(() => result.current.setApiToken('typed'));
    act(() => result.current.save());

    await waitFor(() =>
      expect(showToast.error).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Some settings are not allowed. Check them and try again.',
        }),
      ),
    );
    expect(result.current.apiToken).toBe('typed');
    expect(result.current.form.enabled).toBe(true);
  });
});

describe('paid fetch settings: the Test button', () => {
  it.each(Object.values(HighlightSourceFetchTestStatus))('keeps the %s answer', async (status) => {
    vi.mocked(highlightAdminRepository.testSourceFetch).mockResolvedValueOnce({
      status,
      plan: status === HighlightSourceFetchTestStatus.OK ? 'Starter' : null,
      creditLeftUsd: status === HighlightSourceFetchTestStatus.OK ? 4.5 : null,
    });
    const { result } = await mountHook();

    act(() => result.current.test());

    await waitFor(() => expect(result.current.testResult?.status).toBe(status));
    expect(result.current.testFailed).toBe(false);
  });

  it('reports a failed call', async () => {
    vi.mocked(highlightAdminRepository.testSourceFetch).mockRejectedValueOnce(new Error('down'));
    const { result } = await mountHook();

    act(() => result.current.test());

    await waitFor(() => expect(result.current.testFailed).toBe(true));
    expect(result.current.testResult).toBeNull();
  });

  it('cannot run without a stored token', async () => {
    const { result } = await mountHook({ ...VIEW, hasToken: false });

    expect(result.current.canTest).toBe(false);
  });
});
