import { crc32 } from 'node:zlib';

import {
  FileErrorCode,
  FileFormat,
  type FileJobResult,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToolStatus } from '../../../core/enums/tool-status.enum';
import { runTool } from '../../../core/process/run-tool.utility';
import type { ToolResult } from '../../../core/types/process.types';
import { parseListing } from '../seven-zip.utility';
import { rawZip, runArchive, type RunOptions, unzipped } from './fixtures';

vi.mock('../../../core/process/run-tool.utility', () => ({ runTool: vi.fn() }));

const disposers: (() => Promise<void>)[] = [];

beforeEach(() => {
  vi.mocked(runTool).mockReset();
});

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

type Listed = { name: string; content?: string; attributes?: string; crc?: string; size?: number };

/** The text of `7zz l -slt`, as 7-Zip 26 prints it. */
function listingOf(files: readonly Listed[], encrypted = '-'): string {
  const blocks = files.map(({ name, content = '', attributes = 'A -rw-r--r--', ...given }) =>
    [
      `Path = ${name}`,
      `Size = ${String(given.size ?? content.length)}`,
      `Attributes = ${attributes}`,
      `CRC = ${given.crc ?? crc32(content).toString(16).toUpperCase().padStart(8, '0')}`,
      `Encrypted = ${encrypted}`,
    ].join('\n'),
  );
  return ['Path = x.7z', 'Type = 7z', '', '----------', blocks.join('\n\n'), ''].join('\n');
}

function reply(patch: Partial<ToolResult>): ToolResult {
  return { status: ToolStatus.OK, exitCode: 0, stdout: Buffer.alloc(0), stderr: '', ...patch };
}

/** 7-Zip: `l` answers with the listing, `x -so` with all the bytes one after another. */
function sevenZipSays(files: readonly Listed[], bytes: string, encrypted?: string): void {
  vi.mocked(runTool).mockImplementation((_tool, args) =>
    Promise.resolve(
      reply({ stdout: Buffer.from(args[0] === 'l' ? listingOf(files, encrypted) : bytes) }),
    ),
  );
}

async function run(options: Partial<RunOptions> = {}): Promise<FileJobResult> {
  const content = Buffer.from('377abcaf271c0000', 'hex');
  const { result, dispose } = await runArchive({
    inputs: [{ format: FileFormat.SEVEN_Z, content }],
    outputFormat: FileFormat.ZIP,
    ...options,
  });
  disposers.push(dispose);
  return result;
}

async function filesOf(result: FileJobResult): Promise<Record<string, string>> {
  if (!result.ok) {
    throw new Error(result.errorCode);
  }
  return unzipped(result.outputs[0].path);
}

const two = [
  { name: 'a.txt', content: 'one' },
  { name: 'ملف.txt', content: 'three' },
];
const corrupt = { ok: false, errorCode: FileErrorCode.SOURCE_CORRUPT };
const open = {
  type: FileOpType.PASSWORD,
  mode: FilePasswordMode.REMOVE,
  passwordRef: 'p',
} as const;

describe('reading a 7-Zip listing', () => {
  it('leaves folders out and tells links, devices and files apart', () => {
    const files = [
      { name: 'docs', attributes: 'D drwxr-xr-x' },
      { name: 'folder made on Windows', attributes: 'D' },
      { name: 'docs/a b.txt', content: 'abc' },
      { name: 'link', attributes: 'A lrwxrwxrwx' },
      { name: 'pipe', attributes: 'A prw-r--r--' },
      { name: 'made on Windows.txt', attributes: 'A' },
      { name: 'no checksum', crc: '' },
    ];
    const found = parseListing(listingOf(files)).map(({ name, size, kind }) => [name, size, kind]);
    expect(found).toEqual([
      ['docs/a b.txt', 3, 'file'],
      ['link', 0, 'link'],
      ['pipe', 0, 'special'],
      ['made on Windows.txt', 0, 'file'],
      ['no checksum', 0, 'file'],
    ]);
  });

  // 7-Zip replaces a line feed in a name, but prints these as they are.
  it.each(['b\rFolder = +', 'b\rPath = harmless.txt', 'b\u2028Path = harmless.txt', 'b\rSize = 1'])(
    'takes %j as one name, not as fields of its own',
    (name) => {
      const [found] = parseListing(listingOf([{ name, content: 'words' }]));
      expect(found).toMatchObject({ name, size: 5, kind: 'file' });
    },
  );
});

describe('opening a 7z', () => {
  it('gives every file its own bytes', async () => {
    sevenZipSays(two, 'onethree');
    expect(await filesOf(await run())).toEqual({ 'a.txt': 'one', 'ملف.txt': 'three' });
  });

  it.each([
    ['fewer bytes than it promised', two, 'onethre'],
    ['more bytes than it promised', two, 'onethreee'],
    ['bytes with another checksum', two, 'onethreE'],
  ])('refuses one that unpacks to %s', async (_name, files, bytes) => {
    sevenZipSays(files, bytes);
    expect(await run()).toEqual(corrupt);
  });

  it('refuses unsafe names, bombs and too many bytes from the listing alone', async () => {
    sevenZipSays([{ name: '../../etc/x', content: 'x' }], 'x');
    expect(await run()).toEqual({ ok: false, errorCode: FileErrorCode.REFUSED_UNSAFE });
    sevenZipSays([{ name: 'b', size: 40_000_000 }], '');
    expect(await run()).toMatchObject({ errorParams: { limit: 'compressionRatio' } });
    sevenZipSays([{ name: 'b', size: 5000 }], '');
    const over = await run({ limits: { maxOutputBytes: 1000 } });
    expect(over).toMatchObject({ errorParams: { limit: 'unpackedBytes', got: 5000, max: 1000 } });
    expect(vi.mocked(runTool).mock.calls.every(([, args]) => args[0] === 'l')).toBe(true);
  });

  it('asks for a password, and gives it on standard input only', async () => {
    sevenZipSays(two, 'onethree', '+');
    expect(await run()).toEqual({ ok: false, errorCode: FileErrorCode.PASSWORD_REQUIRED });
    const opened = await run({ ops: [open], secrets: { p: 'made-up' } });
    expect(await filesOf(opened)).toHaveProperty('a.txt', 'one');
    const [, args, options] = vi.mocked(runTool).mock.lastCall ?? [];
    expect(options?.stdin).toBe('made-up\n');
    expect(args?.join(' ')).not.toContain('made-up');
  });

  it.each([
    [{ stderr: 'ERROR: Wrong password?' }, FileErrorCode.PASSWORD_REQUIRED],
    [{ stderr: 'E_FAIL: No space left on device' }, FileErrorCode.BUSY],
    [{ stderr: "ERROR: Can't allocate required memory!" }, FileErrorCode.LIMIT_EXCEEDED],
    [{ stderr: 'ERROR: Unsupported Method : a.txt' }, FileErrorCode.UNSUPPORTED_SOURCE],
    [{ stderr: 'ERROR: Data Error : a.txt' }, FileErrorCode.SOURCE_CORRUPT],
    [{ status: ToolStatus.OUTPUT_LIMIT }, FileErrorCode.SOURCE_CORRUPT],
    [{ status: ToolStatus.TIMED_OUT }, FileErrorCode.TIMEOUT],
    [{ status: ToolStatus.SPAWN_FAILED }, FileErrorCode.ENGINE_UNAVAILABLE],
  ])('understands %j', async (patch, errorCode) => {
    vi.mocked(runTool).mockResolvedValue(reply({ status: ToolStatus.FAILED, ...patch }));
    expect(await run()).toMatchObject({ ok: false, errorCode });
  });
});

describe('a ZIP that yauzl cannot unpack', () => {
  it('goes to 7-Zip when a file is packed another way, and only when it is wanted', async () => {
    sevenZipSays([], 'onethree');
    // Deflate64, which Windows writes for large files.
    const content = rawZip(two.map((file) => ({ ...file, method: 9 })));
    const inputs = [{ format: FileFormat.ZIP, content }];
    expect(await filesOf(await run({ inputs }))).toEqual({ 'a.txt': 'one', 'ملف.txt': 'three' });
    vi.mocked(runTool).mockClear();
    expect(await run({ inputs, outputFormat: FileFormat.JSON })).toMatchObject({ ok: true });
    expect(runTool).not.toHaveBeenCalled();
  });
});
