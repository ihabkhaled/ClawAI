import { type Mock, vi } from 'vitest';

import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { RECAPTCHA_VERIFY_URL, TURNSTILE_VERIFY_URL } from '../../constants/anti-abuse.constants';
import { CaptchaHttpAdapter } from '../captcha-http.adapter';

const FORM = new URLSearchParams({ secret: 'super-secret-value', response: 'token' });

describe('CaptchaHttpAdapter URL guard (TD-038)', () => {
  let fetchMock: Mock;
  let adapter: CaptchaHttpAdapter;

  beforeEach(async () => {
    fetchMock = vi.fn().mockResolvedValue(new Response('{"success":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    adapter = new CaptchaHttpAdapter(await createLoadedSettingsReader());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([TURNSTILE_VERIFY_URL, RECAPTCHA_VERIFY_URL])(
    'reaches the allowed host %s',
    async (url) => {
      await expect(adapter.postForm(url, FORM)).resolves.toEqual({ success: true });
      expect(fetchMock.mock.calls[0]?.[0]).toBe(url);
    },
  );

  // Rule 76: the wait is the registry setting auth.captchaVerifyTimeoutMs (default 4000).
  it('waits the default 4000 ms for the provider', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await adapter.postForm(TURNSTILE_VERIFY_URL, FORM);
    expect(timeout).toHaveBeenCalledWith(4000);
  });

  it('waits the stored 9000 ms when an administrator changed the setting', async () => {
    const tuned = new CaptchaHttpAdapter(
      await createLoadedSettingsReader(async () => [
        storedRow('auth.captchaVerifyTimeoutMs', '9000'),
      ]),
    );
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await tuned.postForm(TURNSTILE_VERIFY_URL, FORM);
    expect(timeout).toHaveBeenCalledWith(9000);
  });

  it.each([
    'https://evil.example.com/siteverify',
    'http://127.0.0.1:6379/',
    'https://169.254.169.254/latest',
  ])('refuses %s without sending the secret', async (url) => {
    await expect(adapter.postForm(url, FORM)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
