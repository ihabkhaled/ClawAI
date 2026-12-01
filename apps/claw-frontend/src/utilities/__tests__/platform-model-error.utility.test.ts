import { HighlightErrorCode } from '@claw/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PLATFORM_MODEL_ERROR_MESSAGE_KEYS } from '@/constants/platform-model.constants';
import { LivePolicyModelErrorCode } from '@/enums/live-policy-model-error-code.enum';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import {
  platformModelErrorKey,
  showPolicySaveError,
} from '@/utilities/platform-model-error.utility';
import { showToast } from '@/utilities/toast.utility';

const t = (key: string): string => key;

afterEach(() => vi.restoreAllMocks());

describe('refused model chain saves', () => {
  it('has a sentence for all four refusals of both policies', () => {
    const codes = [
      HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_STYLE_MISMATCH,
      HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_UNKNOWN,
      HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_NOT_VISION,
      HighlightErrorCode.HIGHLIGHT_POLICY_CATALOG_UNAVAILABLE,
      ...Object.values(LivePolicyModelErrorCode),
    ];
    for (const code of codes) {
      expect(platformModelErrorKey({ code })).toMatch(/^platformModels\.errors\./u);
    }
    expect(PLATFORM_MODEL_ERROR_MESSAGE_KEYS.size).toBe(codes.length);
  });

  it('is what the Highlight admin screen says, never the code or the server text', () => {
    expect(
      highlightRequestErrorMessage(
        { code: HighlightErrorCode.HIGHLIGHT_POLICY_CATALOG_UNAVAILABLE, message: 'server' },
        t,
        'highlights.admin.saveError',
      ),
    ).toBe('platformModels.errors.catalogUnavailable');
  });

  it('shows the Live admin the translated sentence', () => {
    const error = vi.spyOn(showToast, 'error').mockImplementation(() => undefined);
    const apiError = vi.spyOn(showToast, 'apiError').mockImplementation(() => undefined);
    showPolicySaveError(
      { code: LivePolicyModelErrorCode.UNKNOWN_MODEL },
      t,
      'live.admin.saveError',
    );
    expect(error).toHaveBeenCalledWith({
      title: 'common.error',
      description: 'platformModels.errors.unknownModel',
    });
    expect(apiError).not.toHaveBeenCalled();
  });

  it('leaves any other failure to the usual toast', () => {
    const apiError = vi.spyOn(showToast, 'apiError').mockImplementation(() => undefined);
    const other = { code: 'LIVE_POLICY_INVALID' };
    showPolicySaveError(other, t, 'live.admin.saveError');
    expect(apiError).toHaveBeenCalledWith(other, 'live.admin.saveError');
    expect(platformModelErrorKey(null)).toBeNull();
  });
});
