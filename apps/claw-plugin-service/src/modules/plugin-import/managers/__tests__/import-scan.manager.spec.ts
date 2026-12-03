import { FileScanVerdict } from '../../../../common/enums/file-scan-verdict.enum';
import { ImportErrorCode } from '../../../../common/enums/import-error-code.enum';
import { PluginImportError } from '../../errors/plugin-import.error';
import { ImportScanManager } from '../import-scan.manager';

const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
const GZIP = Buffer.from([0x1f, 0x8b, 8, 0, 1, 2]);

function build(verdict: FileScanVerdict | ((index: number) => FileScanVerdict)) {
  let calls = 0;
  const client = {
    scan: vi.fn(async () => {
      const result = typeof verdict === 'function' ? verdict(calls) : verdict;
      calls += 1;
      return result;
    }),
  };
  return { client, manager: new ImportScanManager(client as never) };
}

async function refusal(run: Promise<unknown>): Promise<PluginImportError> {
  let error: unknown;
  try {
    await run;
  } catch (thrown) {
    error = thrown;
  }
  expect(error).toBeInstanceOf(PluginImportError);
  return error as PluginImportError;
}

describe('ImportScanManager', () => {
  it('passes a clean archive and names it by what its bytes are, not by the name the user typed', async () => {
    const { client, manager } = build(FileScanVerdict.CLEAN);

    await manager.assertArchiveClean(ZIP);
    await manager.assertArchiveClean(GZIP);

    expect(client.scan).toHaveBeenNthCalledWith(1, {
      filename: 'plugin-archive.zip',
      mimeType: 'application/zip',
      content: ZIP,
    });
    expect(client.scan).toHaveBeenNthCalledWith(2, {
      filename: 'plugin-archive.tgz',
      mimeType: 'application/gzip',
      content: GZIP,
    });
  });

  it('still scans bytes that look like no archive at all (the reader refuses them afterwards)', async () => {
    const { client, manager } = build(FileScanVerdict.CLEAN);

    await manager.assertArchiveClean(Buffer.from('not an archive'));

    expect(client.scan).toHaveBeenCalledWith(
      expect.objectContaining({ mimeType: 'application/octet-stream' }),
    );
  });

  it('refuses an infected or blocked archive with a stable code', async () => {
    const { manager } = build(FileScanVerdict.REJECTED);

    const error = await refusal(manager.assertArchiveClean(ZIP));

    expect(error.importCode).toBe(ImportErrorCode.SCAN_REJECTED);
    expect(error.getStatus()).toBe(422);
  });

  it('refuses with the shared 503 when the scanner cannot answer', async () => {
    const { manager } = build(FileScanVerdict.UNAVAILABLE);

    const error = await refusal(manager.assertArchiveClean(ZIP));

    expect(error.importCode).toBe(ImportErrorCode.SCAN_UNAVAILABLE);
    expect(error.getStatus()).toBe(503);
    expect(JSON.stringify(error.getResponse())).not.toMatch(
      /file-service|clamav|\d+\.\d+\.\d+\.\d+/i,
    );
  });

  it('scans every fetched source file as plain text and stops at the first bad one', async () => {
    const { client, manager } = build((index) =>
      index === 1 ? FileScanVerdict.REJECTED : FileScanVerdict.CLEAN,
    );
    const files = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => ({
      path: `skills/${name}/SKILL.md`,
      content: Buffer.from(name),
    }));

    const error = await refusal(manager.assertFilesClean(files));

    expect(error.importCode).toBe(ImportErrorCode.SCAN_REJECTED);
    expect(client.scan.mock.calls.length).toBeLessThan(files.length);
    expect(client.scan).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'plugin-file.txt', mimeType: 'text/plain' }),
    );
  });

  it('passes a fetched source whose files are all clean, and an empty one without a call', async () => {
    const { client, manager } = build(FileScanVerdict.CLEAN);

    await manager.assertFilesClean([{ path: 'a.md', content: Buffer.from('a') }]);
    await manager.assertFilesClean([]);

    expect(client.scan).toHaveBeenCalledTimes(1);
  });
  describe('empty bytes', () => {
    it('does not send an empty fetched file (nothing to scan; file-service refuses an empty body) and still scans the rest', async () => {
      const { client, manager } = build(FileScanVerdict.CLEAN);

      await manager.assertFilesClean([
        { path: 'agents/empty.md', content: Buffer.alloc(0) },
        { path: 'skills/a/SKILL.md', content: Buffer.from('# hi') },
      ]);

      expect(client.scan).toHaveBeenCalledTimes(1);
    });

    it('passes a source made only of empty files without a call', async () => {
      const { client, manager } = build(FileScanVerdict.UNAVAILABLE);

      await manager.assertFilesClean([{ path: 'a.md', content: Buffer.alloc(0) }]);

      expect(client.scan).not.toHaveBeenCalled();
    });

    it('does not scan an empty upload, so the archive reader refuses it as an empty upload, not as an outage', async () => {
      const { client, manager } = build(FileScanVerdict.UNAVAILABLE);

      await expect(manager.assertArchiveClean(Buffer.alloc(0))).resolves.toBeUndefined();
      expect(client.scan).not.toHaveBeenCalled();
    });
  });

  describe('which refusal wins', () => {
    const files = ['a', 'b', 'c', 'd'].map((name) => ({
      path: `${name}.md`,
      content: Buffer.from(name),
    }));

    it.each([
      ['an outage first, a refusal later', [FileScanVerdict.UNAVAILABLE, FileScanVerdict.REJECTED]],
      ['a refusal first, an outage later', [FileScanVerdict.REJECTED, FileScanVerdict.UNAVAILABLE]],
    ])('a refusal of the bytes wins over an outage: %s', async (_name, [first, second]) => {
      const verdicts = [first, second];
      const { manager } = build((index) => verdicts.at(index) ?? FileScanVerdict.CLEAN);

      const error = await refusal(manager.assertFilesClean(files));

      expect(error.importCode).toBe(ImportErrorCode.SCAN_REJECTED);
    });
  });

  describe('clean verdicts are remembered briefly', () => {
    const same = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ path: `f${i}.md`, content: Buffer.from('same') }));

    it('scans identical bytes once, inside one source and across previews', async () => {
      const { client, manager } = build(FileScanVerdict.CLEAN);

      await manager.assertFilesClean(same(3));
      await manager.assertFilesClean(same(2));

      expect(client.scan).toHaveBeenCalledTimes(1);
    });

    it('scans different bytes separately', async () => {
      const { client, manager } = build(FileScanVerdict.CLEAN);

      await manager.assertFilesClean([
        { path: 'a.md', content: Buffer.from('one') },
        { path: 'b.md', content: Buffer.from('two') },
      ]);

      expect(client.scan).toHaveBeenCalledTimes(2);
    });

    it.each([FileScanVerdict.REJECTED, FileScanVerdict.UNAVAILABLE])(
      'never remembers %s: the same bytes are asked again',
      async (verdict) => {
        const { client, manager } = build(verdict);
        const one = [{ path: 'a.md', content: Buffer.from('x') }];

        await refusal(manager.assertFilesClean(one));
        await refusal(manager.assertFilesClean(one));

        expect(client.scan).toHaveBeenCalledTimes(2);
      },
    );

    it('forgets a clean verdict after a few minutes', async () => {
      vi.useFakeTimers();
      try {
        const { client, manager } = build(FileScanVerdict.CLEAN);
        const one = [{ path: 'a.md', content: Buffer.from('x') }];

        await manager.assertFilesClean(one);
        vi.advanceTimersByTime(60_000);
        await manager.assertFilesClean(one);
        expect(client.scan).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(10 * 60_000);
        await manager.assertFilesClean(one);
        expect(client.scan).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not remember an archive upload: each upload is scanned', async () => {
      const { client, manager } = build(FileScanVerdict.CLEAN);

      await manager.assertArchiveClean(ZIP);
      await manager.assertArchiveClean(ZIP);

      expect(client.scan).toHaveBeenCalledTimes(2);
    });
  });
});
