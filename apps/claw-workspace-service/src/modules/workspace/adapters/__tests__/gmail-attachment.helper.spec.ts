import { Logger } from '@nestjs/common';
import { vi } from 'vitest';

import { AppConfig, type AppConfigType } from '../../../../app/config/app.config';
import { guardedFetch } from '../../../../common/utilities/guarded-fetch.utility';
import { uploadInternal } from '../../../../common/utilities/file-service-client.utility';
import { GmailAttachmentHelper } from '../gmail-attachment.helper';

vi.mock('../../../../common/utilities/guarded-fetch.utility', () => ({ guardedFetch: vi.fn() }));
vi.mock('../../../../common/utilities/file-service-client.utility', () => ({
  uploadInternal: vi.fn(),
}));

const SECRET_NAME = 'quarterly-secret-plan.pdf';
const payload = {
  partId: '0',
  mimeType: 'multipart/mixed',
  parts: [
    {
      partId: '1',
      mimeType: 'application/pdf',
      filename: SECRET_NAME,
      body: { attachmentId: 'att-1', size: 100 },
    },
  ],
};

describe('GmailAttachmentHelper logging when file-service refuses an attachment (rule 73)', () => {
  let logged: string[];

  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      WORKSPACE_GMAIL_FETCH_ATTACHMENTS: true,
      WORKSPACE_GMAIL_MAX_ATTACHMENT_BYTES: 1000,
    } as AppConfigType);
    vi.mocked(guardedFetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: Buffer.from('bytes').toString('base64url') }),
    } as Response);
    logged = [];
    const capture = (message: unknown): void => {
      logged.push(String(message));
    };
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(capture);
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  const run = () =>
    new GmailAttachmentHelper().fetchAndPersistAttachments({
      accessToken: 't',
      messageId: 'm1',
      userId: 'u1',
      payload: payload as never,
    });

  it('skips a refused attachment and logs a fixed line with the status, never the file name or the refusal text', async () => {
    vi.mocked(uploadInternal).mockRejectedValue(
      new Error(
        `file-service upload-internal 422: File rejected by security checks: antivirus_scan: Eicar-Signature ${SECRET_NAME}`,
      ),
    );

    expect(await run()).toEqual([]);

    const text = logged.join('\n');
    expect(text).not.toContain(SECRET_NAME);
    expect(text).not.toContain('Eicar');
    expect(text).not.toContain('antivirus_scan');
    expect(text).toContain('422');
  });

  it('does not log the file name of an oversize attachment either', async () => {
    vi.mocked(AppConfig.get).mockReturnValue({
      WORKSPACE_GMAIL_FETCH_ATTACHMENTS: true,
      WORKSPACE_GMAIL_MAX_ATTACHMENT_BYTES: 10,
    } as AppConfigType);

    expect(await run()).toEqual([]);

    expect(logged.join('\n')).not.toContain(SECRET_NAME);
  });

  it('logs no status for an error that has none and still never the name', async () => {
    vi.mocked(uploadInternal).mockRejectedValue(new Error(`socket hang up ${SECRET_NAME}`));

    expect(await run()).toEqual([]);

    expect(logged.join('\n')).not.toContain(SECRET_NAME);
  });
});
