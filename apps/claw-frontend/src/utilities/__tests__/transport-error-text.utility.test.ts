// Every 5xx and every dropped connection read in English in all 13 languages.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TRANSPORT_ERROR_TEXT } from '@/constants/transport-error-text.constants';
import { Locale } from '@/enums/locale.enum';
import { httpClient } from '@/lib/http-client';
import { apiClient } from '@/services/shared/api-client';
import { transportErrorText } from '@/utilities/transport-error-text.utility';

describe('the API client sentences follow the page language', () => {
  const path = window.location.pathname;

  afterEach(() => {
    window.history.pushState({}, '', path);
    vi.restoreAllMocks();
  });

  it('words a 5xx and a dropped connection in Arabic on an Arabic page', async () => {
    window.history.pushState({}, '', '/ar/workspace/inbox');
    vi.spyOn(httpClient, 'get').mockRejectedValueOnce({ response: { status: 502, data: {} } });
    await expect(apiClient.get('/x')).rejects.toMatchObject({
      message: TRANSPORT_ERROR_TEXT[Locale.AR].server,
    });

    vi.spyOn(httpClient, 'get').mockRejectedValueOnce(new Error('offline'));
    await expect(apiClient.get('/x')).rejects.toMatchObject({
      message: TRANSPORT_ERROR_TEXT[Locale.AR].network,
    });
  });

  it('has its own words in every language', () => {
    for (const locale of Object.values(Locale)) {
      window.history.pushState({}, '', `/${locale}/files`);
      expect(transportErrorText()).toBe(TRANSPORT_ERROR_TEXT[locale]);
      if (locale !== Locale.EN) {
        expect(transportErrorText().server).not.toBe(TRANSPORT_ERROR_TEXT[Locale.EN].server);
      }
    }
  });
});
