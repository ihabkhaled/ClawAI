import { type Mock, vi } from 'vitest';
import { SharePointAdapter } from '../sharepoint.adapter';
import { WorkspaceConnectorStatus } from '../../../../common/enums/workspace-connector-status.enum';
import { FileScanVerdict } from '../../../../common/enums/file-scan-verdict.enum';
import { scanBytesInternal } from '../../../../common/utilities/file-scan-client.utility';

// The upload scan has its own spec; here it is a switch so each adapter's relay can be tested clean, refused
// and unjudged. Its default is CLEAN so the existing upload behaviour is tested unchanged.
vi.mock('../../../../common/utilities/file-scan-client.utility', () => ({
  scanBytesInternal: vi.fn(),
}));

global.fetch = vi.fn();

describe('SharePointAdapter', () => {
  let adapter: SharePointAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(scanBytesInternal).mockResolvedValue(FileScanVerdict.CLEAN);
    adapter = new SharePointAdapter();
  });

  describe('healthCheck', () => {
    it('should return CONNECTED on 200 response', async () => {
      (global.fetch as Mock).mockResolvedValue({ ok: true, status: 200 });
      const result = await adapter.healthCheck('token-abc');
      expect(result.status).toBe(WorkspaceConnectorStatus.CONNECTED);
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it('should return DISCONNECTED on 401', async () => {
      (global.fetch as Mock).mockResolvedValue({ ok: false, status: 401 });
      const result = await adapter.healthCheck('bad-token');
      expect(result.status).toBe(WorkspaceConnectorStatus.DISCONNECTED);
      expect(result.errorMessage).toBe('Unauthorized');
    });

    it('should return DEGRADED on non-401 HTTP error', async () => {
      (global.fetch as Mock).mockResolvedValue({ ok: false, status: 503 });
      const result = await adapter.healthCheck('token');
      expect(result.status).toBe(WorkspaceConnectorStatus.DEGRADED);
      expect(result.errorMessage).toBe('HTTP 503');
    });

    it('should return DISCONNECTED on network error', async () => {
      (global.fetch as Mock).mockRejectedValue(new Error('ECONNREFUSED'));
      const result = await adapter.healthCheck('token');
      expect(result.status).toBe(WorkspaceConnectorStatus.DISCONNECTED);
      expect(result.errorMessage).toBe('ECONNREFUSED');
    });
  });

  describe('getCapabilities', () => {
    it('supports OAuth only, not PAT', () => {
      const caps = adapter.getCapabilities();
      expect(caps.supportsOAuth).toBe(true);
      expect(caps.supportsPat).toBe(false);
    });

    it('does not support delta sync or webhooks', () => {
      const caps = adapter.getCapabilities();
      expect(caps.supportsDeltaSync).toBe(false);
      expect(caps.supportsWebhooks).toBe(false);
    });

    it('includes DOCUMENT in object types', () => {
      expect(adapter.getCapabilities().objectTypes).toEqual(['DOCUMENT']);
    });
  });

  describe('getDefaultScopes', () => {
    it('returns a non-empty array', () => {
      const scopes = adapter.getDefaultScopes();
      expect(Array.isArray(scopes)).toBe(true);
      expect(scopes.length).toBeGreaterThan(0);
    });
  });

  describe('exchangeCodeForTokens', () => {
    it('exchanges a code for tokens', async () => {
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: async () => ({
          access_token: 'at',
          refresh_token: 'rt',
          expires_in: 3600,
          scope: 'Sites.Read.All offline_access',
        }),
      });
      const tokens = await adapter.exchangeCodeForTokens('code', 'https://cb', 'verifier', {
        clientId: 'id',
        clientSecret: 'secret',
      });
      expect(tokens.accessToken).toBe('at');
      expect(tokens.scopes).toEqual(['Sites.Read.All', 'offline_access']);
    });

    it('throws when app credentials are missing', async () => {
      await expect(
        adapter.exchangeCodeForTokens('code', 'https://cb', undefined, {}),
      ).rejects.toThrow(/clientId and clientSecret/);
    });

    it('throws on a non-ok token response', async () => {
      (global.fetch as Mock).mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ error: 'invalid_grant' }),
      });
      await expect(
        adapter.exchangeCodeForTokens('code', 'https://cb', undefined, {
          clientId: 'id',
          clientSecret: 'secret',
        }),
      ).rejects.toThrow();
    });
  });

  describe('refreshTokens', () => {
    it('refreshes and normalizes the token response', async () => {
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ access_token: 'at2', refresh_token: 'rt2', expires_in: 3600 }),
      });
      const tokens = await adapter.refreshTokens('rt', { clientId: 'id', clientSecret: 'secret' });
      expect(tokens.accessToken).toBe('at2');
    });

    it('throws when app credentials are missing', async () => {
      await expect(adapter.refreshTokens('rt', {})).rejects.toThrow(/clientId and clientSecret/);
    });
  });

  describe('syncObjects', () => {
    const site = (overrides: Record<string, unknown> = {}) => ({
      id: 'site1',
      name: 'Engineering',
      displayName: 'Engineering Hub',
      webUrl: 'https://contoso.sharepoint.com/sites/eng',
      description: 'Team site',
      createdDateTime: '2026-01-01T00:00:00Z',
      lastModifiedDateTime: '2026-01-02T00:00:00Z',
      ...overrides,
    });

    it('maps sites to SyncedObject', async () => {
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ value: [site()] }),
      });

      const result = await adapter.syncObjects('token');

      expect(result.objectsFound).toBe(1);
      expect(result.objects).toEqual([
        expect.objectContaining({
          externalId: 'site1',
          type: 'DOCUMENT',
          title: 'Engineering Hub',
          content: 'Team site',
          url: 'https://contoso.sharepoint.com/sites/eng',
        }),
      ]);
    });

    it('falls back to name when displayName is absent', async () => {
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ value: [site({ displayName: undefined })] }),
      });
      const result = await adapter.syncObjects('token');
      expect(result.objects[0]?.title).toBe('Engineering');
    });

    it('throws on a non-ok list response', async () => {
      (global.fetch as Mock).mockResolvedValue({ ok: false, status: 500 });
      await expect(adapter.syncObjects('token')).rejects.toThrow(/HTTP 500/);
    });
  });

  describe('fetchObjectDetails', () => {
    it('DOCUMENT — resolves by externalId', async () => {
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: 'site1',
          name: 'Engineering',
          displayName: 'Engineering Hub',
          webUrl: 'https://contoso.sharepoint.com/sites/eng',
          createdDateTime: '2026-01-01T00:00:00Z',
          lastModifiedDateTime: '2026-01-02T00:00:00Z',
        }),
      });
      const live = await adapter.fetchObjectDetails('token', 'site1', 'DOCUMENT');
      expect(live?.title).toBe('Engineering Hub');
    });

    it('returns null for a non-DOCUMENT object type', async () => {
      const live = await adapter.fetchObjectDetails('token', 'site1', 'REPOSITORY');
      expect(live).toBeNull();
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('returns null on 404', async () => {
      (global.fetch as Mock).mockResolvedValue({ ok: false, status: 404 });
      const live = await adapter.fetchObjectDetails('token', 'missing', 'DOCUMENT');
      expect(live).toBeNull();
    });

    it('throws on a non-404 HTTP error', async () => {
      (global.fetch as Mock).mockResolvedValue({ ok: false, status: 500 });
      await expect(adapter.fetchObjectDetails('token', 'site1', 'DOCUMENT')).rejects.toThrow(
        /HTTP 500/,
      );
    });
  });

  describe('downloadFileContent', () => {
    // TD-040. Same Graph /content 302 as OneDrive: one hop, public https
    // only, and our bearer token never goes to the CDN.
    it('follows the Graph 302 to the CDN without the bearer token', async () => {
      const cdn = 'https://contoso.sharepoint.com/_layouts/15/download.aspx?tempauth=signed';
      (global.fetch as Mock)
        .mockResolvedValueOnce({
          ok: false,
          status: 302,
          headers: new Map([['location', cdn]]),
        })
        .mockResolvedValueOnce({ ok: true, status: 200, body: {}, headers: new Map() });
      await adapter.downloadFileContent('token', 'item1', { driveId: 'drive1' });
      const [hop, hopInit] = (global.fetch as Mock).mock.calls[1] as [string, RequestInit];
      expect(hop).toBe(cdn);
      expect(hopInit.headers).toBeUndefined();
      expect(hopInit.redirect).toBe('error');
    });

    it('refuses a Graph redirect to plain http', async () => {
      (global.fetch as Mock).mockResolvedValueOnce({
        ok: false,
        status: 302,
        headers: new Map([['location', 'http://contoso.sharepoint.com/f']]),
      });
      await expect(
        adapter.downloadFileContent('token', 'item1', { driveId: 'drive1' }),
      ).rejects.toThrow(/download redirect refused/);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('streams file bytes when driveId metadata is present', async () => {
      (global.fetch as Mock).mockResolvedValue({
        ok: true,
        status: 200,
        body: {},
        headers: new Map([
          ['content-length', '512'],
          ['content-type', 'application/pdf'],
        ]),
      });
      const stream = await adapter.downloadFileContent('token', 'item1', {
        driveId: 'drive1',
        name: 'report.pdf',
      });
      expect(stream?.filename).toBe('report.pdf');
      expect(stream?.sizeBytes).toBe(512);
    });

    it('returns null when driveId metadata is missing — cannot resolve without it', async () => {
      const stream = await adapter.downloadFileContent('token', 'item1');
      expect(stream).toBeNull();
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('returns null on 404', async () => {
      (global.fetch as Mock).mockResolvedValue({ ok: false, status: 404 });
      const stream = await adapter.downloadFileContent('token', 'item1', { driveId: 'drive1' });
      expect(stream).toBeNull();
    });

    it('throws on a non-404 HTTP error', async () => {
      (global.fetch as Mock).mockResolvedValue({ ok: false, status: 500, body: null });
      await expect(
        adapter.downloadFileContent('token', 'item1', { driveId: 'drive1' }),
      ).rejects.toThrow(/HTTP 500/);
    });
  });

  describe('write actions', () => {
    describe('UPLOAD_SHAREPOINT', () => {
      it('PUTs the decoded bytes to the site drive content endpoint', async () => {
        (global.fetch as Mock).mockResolvedValue({
          ok: true,
          json: async () => ({ id: 'new-item', webUrl: 'https://contoso.sharepoint.com/new-item' }),
        });
        const result = await adapter.executeWriteAction('token', 'UPLOAD_SHAREPOINT', {
          siteId: 'site1',
          driveId: 'drive1',
          parentFolderPath: '/Shared Documents',
          fileName: 'report.pdf',
          contentBase64: Buffer.from('hello').toString('base64'),
        });
        expect(result.success).toBe(true);
        const [url, init] = (global.fetch as Mock).mock.calls[0] as [string, RequestInit];
        expect(url).toContain('/sites/site1/drives/drive1/root:');
        expect(init.method).toBe('PUT');
      });

      it('rejects a file over the simple-upload size limit', async () => {
        const oversized = Buffer.alloc(5 * 1024 * 1024).toString('base64');
        const result = await adapter.executeWriteAction('token', 'UPLOAD_SHAREPOINT', {
          siteId: 'site1',
          driveId: 'drive1',
          parentFolderPath: '/Docs',
          fileName: 'big.bin',
          contentBase64: oversized,
        });
        expect(result.success).toBe(false);
        expect(result.errorMessage).toContain('FILE_TOO_LARGE_FOR_SIMPLE_UPLOAD');
        expect(global.fetch).not.toHaveBeenCalled();
        expect(scanBytesInternal).not.toHaveBeenCalled();
      });

      describe('virus scan before the relay (rule 69)', () => {
        const payload = {
          siteId: 'site1',
          driveId: 'drive1',
          parentFolderPath: '/Shared Documents',
          fileName: 'report.pdf',
          contentBase64: Buffer.from('hello').toString('base64'),
        };

        it('sends the exact bytes to the scan, then relays only a clean file', async () => {
          (global.fetch as Mock).mockResolvedValue({ ok: true, json: async () => ({ id: 'x' }) });

          const result = await adapter.executeWriteAction('token', 'UPLOAD_SHAREPOINT', payload);

          expect(result.success).toBe(true);
          expect(scanBytesInternal).toHaveBeenCalledTimes(1);
          expect((global.fetch as Mock).mock.calls).toHaveLength(1);
        });

        it('refuses an infected or blocked file: nothing is sent to Microsoft', async () => {
          vi.mocked(scanBytesInternal).mockResolvedValue(FileScanVerdict.REJECTED);

          const result = await adapter.executeWriteAction('token', 'UPLOAD_SHAREPOINT', payload);

          expect(result.success).toBe(false);
          expect(result.errorMessage).toMatch(/^FILE_SECURITY_CHECK_FAILED/);
          expect(global.fetch).not.toHaveBeenCalled();
        });

        it.each([
          { label: 'trailing slash', name: 'evil.exe/', parent: '/Docs' },
          { label: 'double slash', name: 'evil.exe//', parent: '/Docs' },
          { label: 'dot segment', name: 'evil.exe/.', parent: '/Docs' },
          { label: 'empty name, executable in the folder', name: '', parent: 'docs/evil.exe' },
        ])(
          'refuses a name the relay would read differently ($label): nothing is scanned or sent',
          async ({ name, parent }) => {
            const result = await adapter.executeWriteAction('token', 'UPLOAD_SHAREPOINT', {
              siteId: 'site1',
              driveId: 'drive1',
              parentFolderPath: parent,
              fileName: name,
              contentBase64: Buffer.from('hello').toString('base64'),
            });

            expect(result.success).toBe(false);
            expect(result.errorMessage).toMatch(/^FILE_SECURITY_CHECK_FAILED/);
            expect(scanBytesInternal).not.toHaveBeenCalled();
            expect(global.fetch).not.toHaveBeenCalled();
          },
        );

        it('refuses when the scanner cannot answer: nothing is sent to Microsoft', async () => {
          vi.mocked(scanBytesInternal).mockResolvedValue(FileScanVerdict.UNAVAILABLE);

          const result = await adapter.executeWriteAction('token', 'UPLOAD_SHAREPOINT', payload);

          expect(result.success).toBe(false);
          expect(result.errorMessage).toMatch(/^ANTIVIRUS_UNAVAILABLE/);
          expect(global.fetch).not.toHaveBeenCalled();
        });
      });
    });

    describe('CREATE_SHAREPOINT_LIST_ITEM', () => {
      it('posts fields to the list items endpoint', async () => {
        (global.fetch as Mock).mockResolvedValue({
          ok: true,
          json: async () => ({ id: 'item1' }),
        });
        const result = await adapter.executeWriteAction('token', 'CREATE_SHAREPOINT_LIST_ITEM', {
          siteId: 'site1',
          listId: 'list1',
          fields: { Title: 'New task' },
        });
        expect(result.success).toBe(true);
        const [url, init] = (global.fetch as Mock).mock.calls[0] as [string, RequestInit];
        expect(url).toBe('https://graph.microsoft.com/v1.0/sites/site1/lists/list1/items');
        expect(JSON.parse(init.body as string)).toEqual({ fields: { Title: 'New task' } });
      });
    });

    describe('UPDATE_SHAREPOINT_LIST_ITEM', () => {
      it('PATCHes the item fields endpoint', async () => {
        (global.fetch as Mock).mockResolvedValue({ ok: true, json: async () => ({}) });
        await adapter.executeWriteAction('token', 'UPDATE_SHAREPOINT_LIST_ITEM', {
          siteId: 'site1',
          listId: 'list1',
          itemId: 'item1',
          fields: { Status: 'Done' },
        });
        const [url, init] = (global.fetch as Mock).mock.calls[0] as [string, RequestInit];
        expect(url).toBe(
          'https://graph.microsoft.com/v1.0/sites/site1/lists/list1/items/item1/fields',
        );
        expect(init.method).toBe('PATCH');
        expect(JSON.parse(init.body as string)).toEqual({ Status: 'Done' });
      });
    });

    it('returns success:false for an unsupported action type', async () => {
      const result = await adapter.executeWriteAction('token', 'DELETE_SHAREPOINT', {});
      expect(result.success).toBe(false);
      expect(result.errorMessage).toContain('not supported');
    });

    it('catches a thrown error from the dispatched handler', async () => {
      (global.fetch as Mock).mockRejectedValue(new Error('network down'));
      const result = await adapter.executeWriteAction('token', 'CREATE_SHAREPOINT_LIST_ITEM', {
        siteId: 'site1',
        listId: 'list1',
      });
      expect(result.success).toBe(false);
      expect(result.errorMessage).toBe('network down');
    });
  });

  describe('supportsWrite / getSupportedActionTypes', () => {
    it('supports write actions', () => {
      expect(adapter.supportsWrite()).toBe(true);
    });

    it('lists upload and list-item action types', () => {
      expect(adapter.getSupportedActionTypes()).toEqual(
        expect.arrayContaining([
          'UPLOAD_SHAREPOINT',
          'CREATE_SHAREPOINT_LIST_ITEM',
          'UPDATE_SHAREPOINT_LIST_ITEM',
        ]),
      );
    });
  });
});
