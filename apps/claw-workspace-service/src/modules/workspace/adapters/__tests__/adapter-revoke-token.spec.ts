import { type Mock, vi } from 'vitest';

import { GmailAdapter } from '../gmail.adapter';
import { GoogleCalendarAdapter } from '../google-calendar.adapter';
import { GoogleDriveAdapter } from '../google-drive.adapter';
import { SlackAdapter } from '../slack.adapter';

global.fetch = vi.fn();

const tokens = { accessToken: 'access-value', refreshToken: 'refresh-value', scopes: [] };

describe('adapter revokeToken (account deletion)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['Gmail', () => new GmailAdapter()],
    ['Google Drive', () => new GoogleDriveAdapter()],
    ['Google Calendar', () => new GoogleCalendarAdapter()],
  ])('%s revokes the refresh token at the Google revocation endpoint', async (_name, make) => {
    (global.fetch as Mock).mockResolvedValue({ ok: true });

    await expect(make().revokeToken(tokens)).resolves.toBe(true);

    const [url, init] = (global.fetch as Mock).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://oauth2.googleapis.com/revoke');
    expect(init.method).toBe('POST');
    expect(String(init.body)).toBe('token=refresh-value');
  });

  it('falls back to the access token when there is no refresh token', async () => {
    (global.fetch as Mock).mockResolvedValue({ ok: true });

    await new GmailAdapter().revokeToken({ accessToken: 'access-value', scopes: [] });

    const [, init] = (global.fetch as Mock).mock.calls[0] as [string, RequestInit];
    expect(String(init.body)).toBe('token=access-value');
  });

  it('reports false, without throwing, when Google refuses or is unreachable', async () => {
    (global.fetch as Mock).mockResolvedValueOnce({ ok: false, status: 400 });
    await expect(new GmailAdapter().revokeToken(tokens)).resolves.toBe(false);

    (global.fetch as Mock).mockRejectedValueOnce(new Error('offline'));
    await expect(new GmailAdapter().revokeToken(tokens)).resolves.toBe(false);
  });

  it('Slack revokes the access token with auth.revoke', async () => {
    (global.fetch as Mock).mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });

    await expect(new SlackAdapter().revokeToken(tokens)).resolves.toBe(true);

    const [url, init] = (global.fetch as Mock).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://slack.com/api/auth.revoke');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer access-value');
  });

  it('Slack treats an already revoked token as done and a failure as false', async () => {
    (global.fetch as Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: false, error: 'token_revoked' }),
    });
    await expect(new SlackAdapter().revokeToken(tokens)).resolves.toBe(true);

    (global.fetch as Mock).mockRejectedValueOnce(new Error('offline'));
    await expect(new SlackAdapter().revokeToken(tokens)).resolves.toBe(false);
  });
});
