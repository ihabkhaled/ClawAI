import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useFeedbackAttachments } from '@/hooks/feedback/use-feedback-attachments';
import { ApiClientError, apiClient } from '@/services/shared/api-client';

vi.mock('@/services/shared/api-client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, apiClient: { post: vi.fn() } };
});

const SCREENSHOT = 'data:image/png;base64,AAAA';

async function uploadScreenshot(): Promise<string | null> {
  const { result } = renderHook(() => useFeedbackAttachments());
  await act(async () => {
    await result.current.addDataUrl(SCREENSHOT, 'shot.png', true);
  });
  return result.current.uploadError;
}

describe('useFeedbackAttachments upload refusals', () => {
  beforeEach(() => {
    vi.mocked(apiClient.post).mockReset();
  });

  it('says a file with a virus was blocked, not that the upload failed', async () => {
    vi.mocked(apiClient.post).mockRejectedValue(
      new ApiClientError({
        message: 'File rejected by security checks: antivirus_scan: Win.Test.EICAR_HDB-1',
        status: 422,
        code: 'FILE_SECURITY_CHECK_FAILED',
      }),
    );
    expect(await uploadScreenshot()).toBe('mediaUi.uploadRefusal.infected');
  });

  it('says to try again when the scanner is down', async () => {
    vi.mocked(apiClient.post).mockRejectedValue(
      new ApiClientError({ message: 'x', status: 503, code: 'ANTIVIRUS_UNAVAILABLE' }),
    );
    expect(await uploadScreenshot()).toBe('files.antivirusUnavailable');
  });

  it('says the type is unsupported when the server refuses its MIME type', async () => {
    vi.mocked(apiClient.post).mockRejectedValue(
      new ApiClientError({ message: 'x', status: 400, code: 'INVALID_MIME_TYPE' }),
    );
    expect(await uploadScreenshot()).toBe('mediaUi.uploadRefusal.unsupportedType');
  });

  it('keeps the generic failure for any other error', async () => {
    vi.mocked(apiClient.post).mockRejectedValue(new Error('Network error'));
    expect(await uploadScreenshot()).toBe('feedback.errors.uploadFailed');
  });

  it('adds the attachment and no error when the upload succeeds', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { id: 'f1' }, status: 201 });
    const { result } = renderHook(() => useFeedbackAttachments());
    await act(async () => {
      await result.current.addDataUrl(SCREENSHOT, 'shot.png', true);
    });
    expect(result.current.uploadError).toBeNull();
    expect(result.current.attachments).toHaveLength(1);
  });
});
