import { vi } from 'vitest';

import { FILE_SCAN_MAX_BYTES } from '../../constants/file-scan-client.constants';
import { FileScanVerdict } from '../../enums/file-scan-verdict.enum';
import { BusinessException } from '../../errors/business.exception';
import { scanBytesInternal } from '../file-scan-client.utility';
import {
  assertUploadDraftClean,
  extractUploadBytes,
  resetDraftScanCache,
  scanOutboundBytes,
  uploadRefusalMessage,
} from '../outbound-upload-scan.utility';

vi.mock('../file-scan-client.utility', () => ({ scanBytesInternal: vi.fn() }));

const scan = vi.mocked(scanBytesInternal);

describe('outbound upload scan', () => {
  beforeEach(() => {
    scan.mockReset();
    scan.mockResolvedValue(FileScanVerdict.CLEAN);
    resetDraftScanCache();
  });

  describe('scanOutboundBytes', () => {
    it('scans the exact bytes under the base name of the file', async () => {
      const content = Buffer.from('hello');

      const verdict = await scanOutboundBytes({
        filename: '/Docs/Reports\\q3.pdf',
        mimeType: ' application/pdf ',
        content,
      });

      expect(verdict).toBe(FileScanVerdict.CLEAN);
      expect(scan).toHaveBeenCalledWith({
        filename: 'q3.pdf',
        mimeType: 'application/pdf',
        content,
      });
    });

    it('scans an untyped file as octet-stream', async () => {
      await scanOutboundBytes({ filename: 'a.bin', mimeType: '  ', content: Buffer.from('x') });

      expect(scan).toHaveBeenCalledWith(
        expect.objectContaining({ filename: 'a.bin', mimeType: 'application/octet-stream' }),
      );
    });

    it('cuts a very long name to the 255 characters the scan route accepts', async () => {
      await scanOutboundBytes({
        filename: `${'a'.repeat(400)}.txt`,
        mimeType: 'text/plain',
        content: Buffer.from('x'),
      });

      expect(scan.mock.calls[0]![0].filename).toHaveLength(255);
    });

    it('refuses a file over the scan ceiling without a call, and lets an empty file pass without one', async () => {
      const big = await scanOutboundBytes({
        filename: 'big.bin',
        mimeType: 'application/octet-stream',
        content: Buffer.alloc(FILE_SCAN_MAX_BYTES + 1),
      });
      const empty = await scanOutboundBytes({
        filename: 'empty.txt',
        mimeType: 'text/plain',
        content: Buffer.alloc(0),
      });

      expect(big).toBe(FileScanVerdict.REJECTED);
      expect(empty).toBe(FileScanVerdict.CLEAN);
      expect(scan).not.toHaveBeenCalled();
    });

    it('refuses a declared type longer than the 127 characters the scan route accepts, without a call', async () => {
      const verdict = await scanOutboundBytes({
        filename: 'a.bin',
        mimeType: `application/${'x'.repeat(130)}`,
        content: Buffer.from('x'),
      });

      expect(verdict).toBe(FileScanVerdict.REJECTED);
      expect(scan).not.toHaveBeenCalled();
    });

    it.each([
      ['a name ending in a slash', 'evil.exe/'],
      ['a name ending in two slashes', 'evil.exe//'],
      ['a name ending in a backslash', 'evil.exe\\'],
      ['a name ending in a dot segment', 'evil.exe/.'],
      ['a name ending in a parent segment', 'docs/evil.exe/..'],
      ['a name that is only a dot segment', '..'],
      ['an empty name', ''],
      ['a blank name', '   '],
      ['only separators', '///'],
    ])(
      'refuses %s without a call: the name judged must be the name relayed',
      async (_label, filename) => {
        const verdict = await scanOutboundBytes({
          filename,
          mimeType: 'application/octet-stream',
          content: Buffer.from('x'),
        });

        expect(verdict).toBe(FileScanVerdict.REJECTED);
        expect(scan).not.toHaveBeenCalled();
      },
    );

    it('judges the last non-empty segment of the path that is relayed', async () => {
      await scanOutboundBytes({
        filename: 'a//b/c.pdf',
        mimeType: 'application/pdf',
        content: Buffer.from('x'),
      });

      expect(scan.mock.calls[0]![0].filename).toBe('c.pdf');
    });

    it.each([
      [
        'a CRLF and an injected part',
        'text/plain\r\n\r\nINJECTED\r\n--b\r\nContent-Type: application/x-msdownload',
      ],
      ['a trailing CRLF', 'text/plain\r\n'],
      ['a NUL', 'text/plain\u0000'],
      ['a tab', 'text/\tplain'],
      ['no slash', 'textplain'],
      ['an empty subtype', 'text/'],
      ['a space in the type', 'te xt/plain'],
      ['a quote in the subtype', 'text/pl"ain'],
      ['an unterminated parameter', 'text/plain; charset'],
      ['a second slash', 'text/plain/x'],
    ])('refuses a declared type with %s without a call', async (_label, mimeType) => {
      const verdict = await scanOutboundBytes({
        filename: 'a.txt',
        mimeType,
        content: Buffer.from('x'),
      });

      expect(verdict).toBe(FileScanVerdict.REJECTED);
      expect(scan).not.toHaveBeenCalled();
    });

    it('refuses a bad declared type even for an empty file (the header is relayed whatever the body)', async () => {
      const verdict = await scanOutboundBytes({
        filename: 'a.txt',
        mimeType: 'text/plain\r\nX: y',
        content: Buffer.alloc(0),
      });

      expect(verdict).toBe(FileScanVerdict.REJECTED);
    });

    it.each([
      'text/plain',
      'text/plain; charset=utf-8',
      'text/plain;charset="utf-8"',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/x-7z-compressed',
      'image/svg+xml',
    ])('accepts the ordinary type %s', async (mimeType) => {
      scan.mockClear();

      await scanOutboundBytes({ filename: 'a.bin', mimeType, content: Buffer.from('x') });

      expect(scan).toHaveBeenCalledTimes(1);
    });

    it.each([FileScanVerdict.REJECTED, FileScanVerdict.UNAVAILABLE])(
      'returns the scanner verdict %s unchanged',
      async (verdict) => {
        scan.mockResolvedValue(verdict);

        expect(
          await scanOutboundBytes({
            filename: 'a.txt',
            mimeType: 'text/plain',
            content: Buffer.from('x'),
          }),
        ).toBe(verdict);
      },
    );
  });

  describe('uploadRefusalMessage', () => {
    it('is null for CLEAN and a host-free coded text otherwise', () => {
      expect(uploadRefusalMessage(FileScanVerdict.CLEAN)).toBeNull();
      expect(uploadRefusalMessage(FileScanVerdict.REJECTED)).toMatch(/^FILE_SECURITY_CHECK_FAILED/);
      expect(uploadRefusalMessage(FileScanVerdict.UNAVAILABLE)).toMatch(/^ANTIVIRUS_UNAVAILABLE/);
    });
  });

  describe('extractUploadBytes', () => {
    it('reads the base64 content of OneDrive and SharePoint uploads the way their adapters do', () => {
      for (const type of ['UPLOAD_ONEDRIVE', 'UPLOAD_SHAREPOINT']) {
        const result = extractUploadBytes(type, {
          fileName: 'a.pdf',
          contentBase64: Buffer.from('hello').toString('base64'),
          mimeType: 'application/pdf',
        });
        expect(result?.filename).toBe('a.pdf');
        expect(result?.mimeType).toBe('application/pdf');
        expect(result?.content.toString()).toBe('hello');
      }
    });

    it('reads the text content of a Drive upload as UTF-8 and defaults its type to text/plain', () => {
      const result = extractUploadBytes('UPLOAD_DRIVE', { name: 'n.txt', content: 'héllo' });

      expect(result?.mimeType).toBe('text/plain');
      expect(result?.content.toString('utf8')).toBe('héllo');
    });

    it('is null for every action type that carries no file bytes', () => {
      expect(extractUploadBytes('SEND_EMAIL', { body: 'x' })).toBeNull();
      expect(extractUploadBytes('MOVE_DRIVE', { fileId: 'f' })).toBeNull();
    });
  });

  describe('assertUploadDraftClean', () => {
    const upload = {
      fileName: 'a.pdf',
      contentBase64: Buffer.from('hello').toString('base64'),
      mimeType: 'application/pdf',
    };

    it('lets a clean upload draft and any non-upload draft through (the latter without a scan)', async () => {
      await expect(assertUploadDraftClean('UPLOAD_ONEDRIVE', upload)).resolves.toBeUndefined();
      expect(scan).toHaveBeenCalledTimes(1);

      await expect(assertUploadDraftClean('CREATE_ISSUE', { title: 't' })).resolves.toBeUndefined();
      expect(scan).toHaveBeenCalledTimes(1);
    });

    it('refuses an infected upload draft with the 422 code file-service uses', async () => {
      scan.mockResolvedValue(FileScanVerdict.REJECTED);

      const error = await assertUploadDraftClean('UPLOAD_SHAREPOINT', upload).catch(
        (e: unknown) => e,
      );

      expect(error).toBeInstanceOf(BusinessException);
      expect(error).toMatchObject({ code: 'FILE_SECURITY_CHECK_FAILED' });
      expect((error as BusinessException).getStatus()).toBe(422);
    });

    describe('a clean verdict is remembered briefly', () => {
      beforeEach(() => {
        resetDraftScanCache();
      });

      it('scans the same bytes under the same name and type once', async () => {
        await assertUploadDraftClean('UPLOAD_ONEDRIVE', upload);
        await assertUploadDraftClean('UPLOAD_ONEDRIVE', upload);

        expect(scan).toHaveBeenCalledTimes(1);
      });

      it('scans again for other bytes, another name or another type (the verdict depends on all three)', async () => {
        await assertUploadDraftClean('UPLOAD_ONEDRIVE', upload);
        await assertUploadDraftClean('UPLOAD_ONEDRIVE', { ...upload, fileName: 'b.pdf' });
        await assertUploadDraftClean('UPLOAD_ONEDRIVE', { ...upload, mimeType: 'text/plain' });
        await assertUploadDraftClean('UPLOAD_ONEDRIVE', {
          ...upload,
          contentBase64: Buffer.from('other').toString('base64'),
        });

        expect(scan).toHaveBeenCalledTimes(4);
      });

      it.each([FileScanVerdict.REJECTED, FileScanVerdict.UNAVAILABLE])(
        'never remembers %s',
        async (verdict) => {
          scan.mockResolvedValue(verdict);

          await expect(assertUploadDraftClean('UPLOAD_ONEDRIVE', upload)).rejects.toBeDefined();
          await expect(assertUploadDraftClean('UPLOAD_ONEDRIVE', upload)).rejects.toBeDefined();

          expect(scan).toHaveBeenCalledTimes(2);
        },
      );

      it('forgets after a few minutes', async () => {
        vi.useFakeTimers();
        try {
          await assertUploadDraftClean('UPLOAD_ONEDRIVE', upload);
          vi.advanceTimersByTime(10 * 60_000);
          await assertUploadDraftClean('UPLOAD_ONEDRIVE', upload);

          expect(scan).toHaveBeenCalledTimes(2);
        } finally {
          vi.useRealTimers();
        }
      });

      it('is not used by the adapters: scanOutboundBytes always asks', async () => {
        const input = {
          filename: 'a.pdf',
          mimeType: 'application/pdf',
          content: Buffer.from('hello'),
        };

        await scanOutboundBytes(input);
        await scanOutboundBytes(input);

        expect(scan).toHaveBeenCalledTimes(2);
      });
    });

    it('refuses with the 503 code when the scanner cannot answer', async () => {
      scan.mockResolvedValue(FileScanVerdict.UNAVAILABLE);

      const error = await assertUploadDraftClean('UPLOAD_DRIVE', {
        name: 'n.txt',
        content: 'x',
      }).catch((e: unknown) => e);

      expect(error).toMatchObject({ code: 'ANTIVIRUS_UNAVAILABLE' });
      expect((error as BusinessException).getStatus()).toBe(503);
    });
  });
});
