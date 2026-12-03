import { type Mock, vi } from 'vitest';

import { FileScanVerdict } from '../../../../common/enums/file-scan-verdict.enum';
import { scanBytesInternal } from '../../../../common/utilities/file-scan-client.utility';
import { GoogleDriveAdapter } from '../../../workspace/adapters/google-drive.adapter';
import { OneDriveAdapter } from '../../../workspace/adapters/onedrive.adapter';
import { SharePointAdapter } from '../../../workspace/adapters/sharepoint.adapter';
import type { WorkspaceActionWithConnector } from '../../types/action.types';
import { ActionExecutionManager } from '../action-execution.manager';

// The scan route is faked at the client; everything else (manager, REAL adapters, the Graph/Drive calls) is
// the production path. Anything that reaches `fetch` here is a relay to Microsoft or Google.
vi.mock('../../../../common/utilities/file-scan-client.utility', () => ({
  scanBytesInternal: vi.fn(),
}));

global.fetch = vi.fn();

const b64 = (text: string): string => Buffer.from(text).toString('base64');

const CASES = [
  {
    provider: 'ONEDRIVE',
    actionType: 'UPLOAD_ONEDRIVE',
    adapter: new OneDriveAdapter(),
    payload: {
      driveId: 'd1',
      parentFolderPath: '/Docs',
      fileName: 'r.pdf',
      contentBase64: b64('x'),
    },
  },
  {
    provider: 'SHAREPOINT',
    actionType: 'UPLOAD_SHAREPOINT',
    adapter: new SharePointAdapter(),
    payload: {
      siteId: 's1',
      driveId: 'd1',
      parentFolderPath: '/Docs',
      fileName: 'r.pdf',
      contentBase64: b64('x'),
    },
  },
  {
    provider: 'GOOGLE_DRIVE',
    actionType: 'UPLOAD_DRIVE',
    adapter: new GoogleDriveAdapter(),
    payload: { name: 'r.txt', content: 'x' },
  },
];

function build(adapter: unknown) {
  return new ActionExecutionManager(
    { getAdapter: vi.fn().mockReturnValue(adapter) } as never,
    { getValidAccessToken: vi.fn().mockResolvedValue('tok') } as never,
    { findById: vi.fn().mockResolvedValue({ id: 'c1', encryptedTokens: 'enc' }) } as never,
  );
}

const actionFor = (provider: string, actionType: string, payload: Record<string, unknown>) =>
  ({
    id: 'a1',
    connectorId: 'c1',
    userId: 'u1',
    actionType,
    payload,
    connector: { id: 'c1', provider },
  }) as unknown as WorkspaceActionWithConnector;

describe.each(CASES)('approved $actionType goes through the virus scan', (testCase) => {
  const run = () =>
    build(testCase.adapter).execute(
      actionFor(testCase.provider, testCase.actionType, testCase.payload),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'created', webUrl: 'https://p.example/created' }),
    });
  });

  it('relays a clean file and reports the provider answer unchanged', async () => {
    vi.mocked(scanBytesInternal).mockResolvedValue(FileScanVerdict.CLEAN);

    const result = await run();

    expect(result.success).toBe(true);
    expect(scanBytesInternal).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('refuses an infected file and relays nothing', async () => {
    vi.mocked(scanBytesInternal).mockResolvedValue(FileScanVerdict.REJECTED);

    const result = await run();

    expect(result.success).toBe(false);
    expect(result.errorMessage).toMatch(/^FILE_SECURITY_CHECK_FAILED/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('refuses while the scanner is down and relays nothing', async () => {
    vi.mocked(scanBytesInternal).mockResolvedValue(FileScanVerdict.UNAVAILABLE);

    const result = await run();

    expect(result.success).toBe(false);
    expect(result.errorMessage).toMatch(/^ANTIVIRUS_UNAVAILABLE/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
