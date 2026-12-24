import { readFile, writeFile } from 'node:fs/promises';

import { FileErrorCode, FileFormat, type FileJobResult, FileOpType } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToolStatus } from '../../../core/enums/tool-status.enum';
import { runTool } from '../../../core/process/run-tool.utility';
import { makeTar, runArchive, type RunOptions, unzipped } from './fixtures';
import { rar4, rar5, RAR5_HEAD, rar5Block, type RarFixtureEntry } from './rar.fixture';

vi.mock('../../../core/process/run-tool.utility', () => ({ runTool: vi.fn() }));

const disposers: (() => Promise<void>)[] = [];

beforeEach(() => {
  vi.mocked(runTool).mockReset();
});

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function run(content: Buffer, options: Partial<RunOptions> = {}): Promise<FileJobResult> {
  const { result, dispose } = await runArchive({
    inputs: [{ format: FileFormat.RAR, content }],
    outputFormat: FileFormat.ZIP,
    ...options,
  });
  disposers.push(dispose);
  return result;
}

/** What bsdtar writes for these files: a tar at the path after `-f`. */
async function bsdtarWrites(entries: Parameters<typeof makeTar>[0]): Promise<void> {
  const tar = await makeTar(entries);
  vi.mocked(runTool).mockImplementation(async (_tool, args) => {
    await writeFile(args[args.indexOf('-f') + 1] ?? '', tar);
    return { status: ToolStatus.OK, exitCode: 0, stdout: Buffer.alloc(0), stderr: '' };
  });
}

const one: RarFixtureEntry[] = [{ name: 'a.txt', content: 'hello' }];

// The messages are the ones bsdtar printed for real encrypted and unsupported fixtures.
describe('what bsdtar failures mean', () => {
  it.each([
    [ToolStatus.FAILED, 'bsdtar: (null)', FileErrorCode.PASSWORD_REQUIRED],
    [ToolStatus.FAILED, 'The archive header is encrypted', FileErrorCode.PASSWORD_REQUIRED],
    [ToolStatus.FAILED, 'RAR solid archive support unavailable.', FileErrorCode.UNSUPPORTED_SOURCE],
    [ToolStatus.FAILED, 'Header CRC error', FileErrorCode.SOURCE_CORRUPT],
    [ToolStatus.FAILED, 'Write error: No space left on device', FileErrorCode.BUSY],
    [ToolStatus.TIMED_OUT, '', FileErrorCode.TIMEOUT],
    [ToolStatus.SPAWN_FAILED, '', FileErrorCode.ENGINE_UNAVAILABLE],
  ])('%s "%s"', async (status, stderr, errorCode) => {
    vi.mocked(runTool).mockResolvedValue({ status, exitCode: 1, stdout: Buffer.alloc(0), stderr });
    expect(await run(rar5(one))).toEqual({ ok: false, errorCode });
    const args = vi.mocked(runTool).mock.lastCall?.[1] ?? [];
    expect(args.at(-1)).toMatch(/^@.*in-0\.rar$/);
  });
});

describe.each([
  ['RAR 4', rar4],
  ['RAR 5', rar5],
])('%s headers against what came out', (_name, make) => {
  it('hands back files whose bytes are the ones that were packed', async () => {
    await bsdtarWrites([{ name: 'docs/', type: 'directory' }, ...one]);
    const result = await run(make([{ name: 'docs', folder: true }, ...one]));
    if (!result.ok) {
      throw new Error(result.errorCode);
    }
    expect(await unzipped(result.outputs[0].path)).toEqual({ 'a.txt': 'hello' });
  });

  it('refuses a file whose bytes changed, which bsdtar passes on without a word', async () => {
    await bsdtarWrites([{ name: 'a.txt', content: 'hellO' }]);
    expect(await run(make(one))).toEqual({ ok: false, errorCode: FileErrorCode.SOURCE_CORRUPT });
  });

  it('counts a locked file instead of handing back its scrambled bytes', async () => {
    const files = [{ name: 'shut.txt', content: '????', locked: true }, ...one];
    await bsdtarWrites(files.map(({ name, content }) => ({ name, content })));
    expect(await run(make(files))).toMatchObject({
      ok: true,
      missed: [{ errorParams: { encrypted: 1 } }],
    });
  });

  it.each([
    ['only locked files', [{ ...one[0], locked: true }], FileErrorCode.PASSWORD_REQUIRED],
    ['one volume of several', [{ ...one[0], goesOn: true }], FileErrorCode.UNSUPPORTED_SOURCE],
  ])('refuses %s before any program runs', async (_case, entries, errorCode) => {
    expect(await run(make(entries as RarFixtureEntry[]))).toEqual({ ok: false, errorCode });
    expect(runTool).not.toHaveBeenCalled();
  });

  it('refuses more files than the limit and an archive that was cut', async () => {
    const many = Array.from({ length: 1005 }, (_, at) => ({ name: `${String(at)}.txt` }));
    const over = await run(make(many), { limits: { maxEntries: 3 } });
    expect(over).toMatchObject({ errorCode: 'LIMIT_EXCEEDED', errorParams: { limit: 'entries' } });
    const whole = make([{ name: 'a.txt', content: 'x'.repeat(90) }]);
    const cut = await run(whole.subarray(0, whole.length - 60));
    expect(cut).toEqual({ ok: false, errorCode: FileErrorCode.SOURCE_CORRUPT });
    expect(runTool).not.toHaveBeenCalled();
  });
});

describe('RAR 5 entries that point at another file', () => {
  const equal: RarFixtureEntry[] = [
    { name: 'first.txt', content: 'same' },
    // Its checksum may be the one of the bytes it stands for.
    { name: 'dir/second.txt', copyOf: 'first.txt', crc: 1234 },
  ];
  // What bsdtar makes of them: the second file has no bytes and it says nothing.
  const said = [{ name: 'first.txt', content: 'same' }, { name: 'dir/second.txt' }];
  const take = (...include: number[]): Partial<RunOptions> => ({
    outputFormat: FileFormat.TXT,
    ops: [{ type: FileOpType.ENTRIES, include }],
  });

  it('gives a file that was stored as "the same as that one" its bytes back', async () => {
    await bsdtarWrites(said);
    const result = await run(rar5(equal));
    if (!result.ok) {
      throw new Error(result.errorCode);
    }
    expect(result.missed).toBeUndefined();
    const files = { 'first.txt': 'same', 'dir/second.txt': 'same' };
    expect(await unzipped(result.outputs[0].path)).toEqual(files);
  });

  it.each([[[2]], [[1, 2]]])('hands back files %j as themselves', async (include) => {
    await bsdtarWrites(said);
    const result = await run(rar5(equal), take(...include));
    if (!result.ok) {
      throw new Error(result.errorCode);
    }
    const texts = await Promise.all(result.outputs.map(({ path }) => readFile(path, 'utf8')));
    expect(texts).toEqual(include.map(() => 'same'));
  });

  it('counts the bytes of every copy against the limit', async () => {
    await bsdtarWrites(said);
    const result = await run(rar5(equal), { limits: { maxOutputBytes: 7 } });
    expect(result).toMatchObject({ errorParams: { limit: 'unpackedBytes', got: 8, max: 7 } });
  });

  it('says that a copy of a file that is not there was left out', async () => {
    await bsdtarWrites([...one, { name: 'dir/second.txt' }]);
    const result = await run(rar5([...one, { name: 'dir/second.txt', copyOf: 'gone.txt' }]));
    expect(result).toMatchObject({ ok: true, missed: [{ errorParams: { links: 1 } }] });
  });

  it('counts a link to a folder, which its header calls a folder', async () => {
    const entries = [...one, { name: 'dir', folder: true, linkTo: '../elsewhere' }];
    await bsdtarWrites([...one, { name: 'dir', type: 'symlink', linkname: '../elsewhere' }]);
    expect(await run(rar5(entries))).toMatchObject({
      ok: true,
      missed: [{ errorParams: { links: 1 } }],
    });
  });
});

it('refuses a RAR 5 header whose extra records are longer than itself', async () => {
  const lying = rar5Block(2, 3, 100, 0, 4, 0, 0, 0, 1, 1, Buffer.from('a'));
  expect(await run(Buffer.concat([RAR5_HEAD, lying, rar5Block(5, 0, 0)]))).toEqual({
    ok: false,
    errorCode: FileErrorCode.SOURCE_CORRUPT,
  });
});

describe('a RAR that hides its list', () => {
  it.each([
    ['RAR 4', rar4(one, 0x80)],
    ['RAR 5', Buffer.concat([RAR5_HEAD, rar5Block(4, 0, 0, 0, 15, Buffer.alloc(16))])],
  ])('asks for a password: %s', async (_name, content) => {
    const result = await run(content);
    expect(result).toEqual({ ok: false, errorCode: FileErrorCode.PASSWORD_REQUIRED });
  });
});
