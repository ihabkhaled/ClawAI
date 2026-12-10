import { scrubRequestLog } from '../utilities/scrub-request-log.utility';

describe('scrubRequestLog', () => {
  it('drops the query of the OAuth callback, which carries the authorization code', () => {
    const scrubbed = scrubRequestLog({
      id: 1,
      method: 'GET',
      url: '/api/v1/plugins/oauth/callback?code=SENTINEL&state=SENTINEL',
      query: { code: 'SENTINEL', state: 'SENTINEL' },
    });

    expect(JSON.stringify(scrubbed)).not.toContain('SENTINEL');
    expect(scrubbed.url).toBe('/api/v1/plugins/oauth/callback');
  });

  it('leaves every other request as it was', () => {
    const request = { url: '/api/v1/plugins/catalog?q=weather', query: { q: 'weather' } };

    expect(scrubRequestLog(request)).toBe(request);
  });
});
