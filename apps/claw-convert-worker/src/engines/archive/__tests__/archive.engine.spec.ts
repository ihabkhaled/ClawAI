import { readFile } from 'node:fs/promises';
import { crc32, gunzipSync, gzipSync } from 'node:zlib';

import {
  FileErrorCode,
  FileFormat,
  FileOpType,
  FilePasswordMode,
  FileQuality,
} from '@claw/shared-types';
import iconv from 'iconv-lite';
import { afterEach, describe, expect, it } from 'vitest';

import { verifyOutputs } from '../../../core/jobs/verify-outputs.utility';
import { uniqueNames } from '../entry-name.utility';
import { makeTar, makeTarGz, rawZip, runArchive, type RunOptions, unzipped } from './fixtures';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function run(options: RunOptions) {
  const ran = await runArchive(options);
  disposers.push(ran.dispose);
  return ran.result;
}

function outputsOf(result: Awaited<ReturnType<typeof run>>) {
  if (!result.ok) {
    throw new Error(`failed: ${result.errorCode} ${JSON.stringify(result.errorParams)}`);
  }
  return result.outputs;
}

async function listing(content: Buffer, format = FileFormat.ZIP) {
  const result = await run({ inputs: [{ format, content }], outputFormat: FileFormat.JSON });
  const text = await readFile(outputsOf(result)[0].path, 'utf8');
  return (JSON.parse(text) as { entries: { name: string; kind: string; encrypted: boolean }[] })
    .entries;
}

const sample = rawZip([
  { name: 'docs/', mode: 0o040755 },
  { name: 'docs/a.pdf', content: '%PDF-1.4 a' },
  { name: 'docs/notes..final.txt', content: 'notes' },
  { name: 'b.pdf', content: '%PDF-1.4 b' },
]);

describe('packing loose files', () => {
  const inputs = [
    { format: FileFormat.TXT, content: 'first', name: 'a.txt' },
    { format: FileFormat.TXT, content: 'second', name: 'A.txt' },
    { format: FileFormat.CSV, content: 'x,y', name: 'C:\\tmp\\تقرير.csv' },
  ];

  it('zips the bytes under their names without overwriting duplicates', async () => {
    const result = await run({ inputs, outputFormat: FileFormat.ZIP });
    expect(await unzipped(outputsOf(result)[0].path)).toEqual({
      'a.txt': 'first',
      'A (2).txt': 'second',
      'تقرير.csv': 'x,y',
    });
  });

  it('writes tar and tar.gz that reopen with the same names', async () => {
    for (const format of [FileFormat.TAR, FileFormat.TAR_GZ]) {
      const result = await run({ inputs, outputFormat: format });
      const bytes = await readFile(outputsOf(result)[0].path);
      expect(format === FileFormat.TAR ? bytes.length % 512 : gunzipSync(bytes).length % 512).toBe(
        0,
      );
      const names = (await listing(bytes, format)).map((entry) => entry.name);
      expect(names).toEqual(['a.txt', 'A (2).txt', 'تقرير.csv']);
    }
  });

  it.each([FileFormat.ZIP, FileFormat.TAR, FileFormat.TAR_GZ])(
    'passes the check the worker itself runs on a %s output',
    async (outputFormat) => {
      const ran = await runArchive({ inputs: inputs.slice(0, 2), outputFormat });
      disposers.push(ran.dispose);
      const checked = await verifyOutputs(ran.result, ran.job.scratchDir, ran.job.limits);
      expect(checked).toMatchObject({ ok: true, outputs: [{ format: outputFormat }] });
    },
  );

  it.each([
    ['too short', [2, 1]],
    ['with a file that is not there', [1, 2, 4]],
    ['with a file twice', [1, 2, 2]],
  ])('refuses a merge order %s instead of losing a file', async (_name, order) => {
    const result = await run({
      inputs,
      outputFormat: FileFormat.ZIP,
      ops: [{ type: FileOpType.MERGE, order }],
    });
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.SOURCE_MISSING });
  });

  it('names a file it has no name for after its position', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.TXT, content: 'x' }],
      outputFormat: FileFormat.ZIP,
    });
    expect(Object.keys(await unzipped(outputsOf(result)[0].path))).toEqual(['file-1.txt']);
  });

  it('keeps zips as files unless merging was asked', async () => {
    const two = [
      { format: FileFormat.ZIP, content: sample, name: 'one.zip' },
      {
        format: FileFormat.TAR,
        content: await makeTar([{ name: 'b.pdf', content: 'T' }]),
        name: 'two.tar',
      },
    ];
    const packed = await run({ inputs: two, outputFormat: FileFormat.ZIP });
    expect(Object.keys(await unzipped(outputsOf(packed)[0].path))).toEqual(['one.zip', 'two.tar']);
    const merged = await run({
      inputs: two,
      outputFormat: FileFormat.ZIP,
      ops: [{ type: FileOpType.MERGE, order: [2, 1] }],
    });
    expect(Object.keys(await unzipped(outputsOf(merged)[0].path))).toEqual([
      'b.pdf',
      'docs/a.pdf',
      'docs/notes..final.txt',
      'b (2).pdf',
    ]);
  });

  it('refuses a size target it cannot reach', async () => {
    const result = await run({
      inputs,
      outputFormat: FileFormat.ZIP,
      ops: [{ type: FileOpType.COMPRESS, targetBytes: 10, quality: FileQuality.HIGH }],
    });
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.TARGET_SIZE_UNREACHABLE });
  });
});

describe('listing and selective extraction', () => {
  it('lists in archive order and leaves folders out', async () => {
    expect((await listing(sample)).map((entry) => entry.name)).toEqual([
      'docs/a.pdf',
      'docs/notes..final.txt',
      'b.pdf',
    ]);
  });

  it('repacks only the named entries', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.ZIP, content: sample }],
      outputFormat: FileFormat.ZIP,
      ops: [{ type: FileOpType.ENTRIES, include: [3] }],
    });
    expect(await unzipped(outputsOf(result)[0].path)).toEqual({ 'b.pdf': '%PDF-1.4 b' });
  });

  it('hands back one entry as itself', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.ZIP, content: sample }],
      outputFormat: FileFormat.TXT,
      ops: [{ type: FileOpType.ENTRIES, include: [2] }],
    });
    const outputs = outputsOf(result);
    expect(outputs).toHaveLength(1);
    expect(outputs[0].suggestedName).toBe('notes..final.txt');
    expect(await readFile(outputs[0].path, 'utf8')).toBe('notes');
  });

  it('takes "only the PDFs" from the output format', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.ZIP, content: sample }],
      outputFormat: FileFormat.PDF,
    });
    expect(outputsOf(result).map((output) => output.suggestedName)).toEqual(['a.pdf', 'b.pdf']);
  });

  it.each([
    ['a position that is not there', FileFormat.ZIP, [9]],
    ['nothing of that format', FileFormat.MP3, undefined],
  ])('says so for %s instead of giving everything', async (_name, outputFormat, include) => {
    const result = await run({
      inputs: [{ format: FileFormat.ZIP, content: sample }],
      outputFormat,
      ...(include && { ops: [{ type: FileOpType.ENTRIES, include }] }),
    });
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.SOURCE_MISSING });
  });

  it('does not rename an entry into another format', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.ZIP, content: sample }],
      outputFormat: FileFormat.PDF,
      ops: [{ type: FileOpType.ENTRIES, include: [2] }],
    });
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.UNSUPPORTED_FORMAT });
  });

  it('decompresses a single gzip file whole', async () => {
    const log = 'line\n'.repeat(5000);
    const result = await run({
      inputs: [{ format: FileFormat.GZ, content: gzipSync(log), name: 'app.log.gz' }],
      outputFormat: FileFormat.TXT,
    });
    expect(outputsOf(result)[0].suggestedName).toBe('app.log');
    expect(await readFile(outputsOf(result)[0].path, 'utf8')).toBe(log);
  });
});

describe('"give me the text files"', () => {
  const mixed = rawZip([
    { name: 'readme.txt', content: 'hello' },
    { name: 'setup.exe', content: 'MZ..' },
    { name: 'data.bin', content: Buffer.from([1, 2, 0, 3]) },
    { name: 'logs.gz', content: gzipSync('packed') },
    { name: 'server.log', content: 'ligne été\nسطر\n' },
    { name: 'README', content: 'BMW notes' },
  ]);

  it('hands back text and leaves programs and packed files out', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.ZIP, content: mixed }],
      outputFormat: FileFormat.TXT,
    });
    expect(outputsOf(result).map((output) => output.suggestedName)).toEqual([
      'readme.txt',
      'server.log',
      'README',
    ]);
  });

  it.each([2, 3, 4])('refuses entry %i as text when it was named', async (position) => {
    const result = await run({
      inputs: [{ format: FileFormat.ZIP, content: mixed }],
      outputFormat: FileFormat.TXT,
      ops: [{ type: FileOpType.ENTRIES, include: [position] }],
    });
    expect(result).toEqual({ ok: false, errorCode: FileErrorCode.UNSUPPORTED_FORMAT });
  });

  it('says so when there is no text at all', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.ZIP, content: rawZip([{ name: 'a.exe', content: 'MZ..' }]) }],
      outputFormat: FileFormat.TXT,
    });
    expect(result).toEqual({ ok: false, errorCode: FileErrorCode.SOURCE_MISSING });
  });
});

describe('the one file inside a .gz', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  /** gzip writes the original name after the ten byte header when flag bit 3 is set. */
  const withName = (content: string, name: string): Buffer => {
    const plain = gzipSync(content);
    plain[3] = 8;
    return Buffer.concat([
      plain.subarray(0, 10),
      Buffer.from(name, 'latin1'),
      Buffer.from([0]),
      plain.subarray(10),
    ]);
  };

  it.each([
    ['text', gzipSync('hello text'), 'content.txt'],
    ['a picture', gzipSync(png), 'content.png'],
    ['unknown bytes', gzipSync(Buffer.from([0, 1, 2, 3, 0])), 'content.bin'],
    ['a stored name', withName('hello', 'notes.csv'), 'notes.csv'],
    ['a stored path', withName('hello', '../../etc/notes.md'), 'notes.md'],
    ['a stored name that is only dots', withName('hello', '..'), 'content.txt'],
    ['a stored name with no end', gzipSync('hello text').fill(8, 3, 4), 'SOURCE_CORRUPT'],
  ])('is named after what it is: %s', async (_name, content, expected) => {
    const inputs = [{ format: FileFormat.GZ, content }];
    const packed = await run({ inputs, outputFormat: FileFormat.ZIP });
    if (!packed.ok) {
      expect(packed.errorCode).toBe(expected);
      return;
    }
    expect(Object.keys(await unzipped(outputsOf(packed)[0].path))).toEqual([expected]);
    expect((await listing(content, FileFormat.GZ)).map((entry) => entry.name)).toEqual([expected]);
  });

  it('keeps the requested type when text is asked for as csv', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.GZ, content: gzipSync('a,b\n1,2') }],
      outputFormat: FileFormat.CSV,
    });
    expect(outputsOf(result)[0]).toMatchObject({ format: 'csv', suggestedName: 'content.csv' });
  });

  it.each([FileFormat.TXT, FileFormat.CSV, FileFormat.PDF])(
    'does not call a packed picture %s',
    async (outputFormat) => {
      const result = await run({
        inputs: [{ format: FileFormat.GZ, content: gzipSync(png), name: 'photo.gz' }],
        outputFormat,
      });
      expect(result).toEqual({ ok: false, errorCode: FileErrorCode.SOURCE_MISSING });
    },
  );
});

describe('hostile and broken input', () => {
  it.each([FileFormat.ZIP, FileFormat.CSV])(
    'refuses an entry whose bytes changed after it was packed (to %s)',
    async (outputFormat) => {
      const content = rawZip([
        { name: 'data.csv', content: 'alice,9000', crc: crc32('alice,1000') },
      ]);
      const result = await run({ inputs: [{ format: FileFormat.ZIP, content }], outputFormat });
      expect(result).toEqual({ ok: false, errorCode: FileErrorCode.SOURCE_CORRUPT });
    },
  );

  const zipOf = (content: Buffer) => ({
    inputs: [{ format: FileFormat.ZIP, content }],
    outputFormat: FileFormat.ZIP,
  });

  it.each(['../evil.sh', 'a/../../evil', '/etc/passwd', 'C:\\Windows\\x.dll', '..\\x', 'a\0b'])(
    'refuses the whole zip for the entry %j',
    async (name) => {
      const result = await run(zipOf(rawZip([{ name: 'ok.txt', content: 'ok' }, { name }])));
      expect(result).toEqual({ ok: false, errorCode: FileErrorCode.REFUSED_UNSAFE });
    },
  );

  it.each([FileFormat.ZIP, FileFormat.JSON])(
    'refuses a path longer than any system opens (to %s)',
    async (outputFormat) => {
      const name = `${'a/'.repeat(30_000)}f.txt`;
      const result = await run({ ...zipOf(rawZip([{ name }])), outputFormat });
      expect(result).toEqual({ ok: false, errorCode: FileErrorCode.REFUSED_UNSAFE });
    },
  );

  it.each(['../evil', '/root/x'])('refuses a tar.gz entry %j', async (name) => {
    const result = await run({
      inputs: [{ format: FileFormat.TAR_GZ, content: await makeTarGz([{ name, content: 'x' }]) }],
      outputFormat: FileFormat.ZIP,
    });
    expect(result).toEqual({ ok: false, errorCode: FileErrorCode.REFUSED_UNSAFE });
  });

  it('leaves links and devices out and reports them', async () => {
    const content = await makeTar([
      { name: 'x', type: 'symlink', linkname: '/etc/passwd' },
      { name: 'hard', type: 'link', linkname: '../../secret' },
      { name: 'dev', type: 'character-device' },
      { name: 'x/inside.txt', content: 'safe' },
    ]);
    const result = await run({
      inputs: [{ format: FileFormat.TAR, content }],
      outputFormat: FileFormat.ZIP,
    });
    expect(await unzipped(outputsOf(result)[0].path)).toEqual({ 'x/inside.txt': 'safe' });
    expect(result).toMatchObject({
      missed: [{ errorCode: FileErrorCode.PARTIAL, errorParams: { links: 2, special: 1 } }],
    });
  });

  it('skips a zip symlink', async () => {
    const result = await run(
      zipOf(
        rawZip([
          { name: 'l', content: '/etc/shadow', mode: 0o120777 },
          { name: 'r', content: '1' },
        ]),
      ),
    );
    expect(await unzipped(outputsOf(result)[0].path)).toEqual({ r: '1' });
  });

  it('asks for a password when everything is locked', async () => {
    const result = await run(zipOf(rawZip([{ name: 's.txt', content: 'zz', flags: 1 }])));
    expect(result).toEqual({ ok: false, errorCode: FileErrorCode.PASSWORD_REQUIRED });
  });

  it('refuses a password operation rather than making an unprotected archive', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.TXT, content: 'a' }],
      outputFormat: FileFormat.ZIP,
      ops: [{ type: FileOpType.PASSWORD, mode: FilePasswordMode.ADD, passwordRef: 'p' }],
    });
    expect(result).toEqual({ ok: false, errorCode: FileErrorCode.PASSWORD_REQUIRED });
  });

  it.each([
    ['a truncated zip', FileFormat.ZIP, sample.subarray(0, sample.length - 30)],
    ['a pdf renamed to zip', FileFormat.ZIP, Buffer.from('%PDF-1.4 hello')],
    ['junk named tar', FileFormat.TAR, Buffer.alloc(2048, 7)],
    ['a broken gzip', FileFormat.TAR_GZ, Buffer.from([0x1f, 0x8b, 8, 0, 1, 2, 3])],
    ['text named 7z', FileFormat.SEVEN_Z, Buffer.from('#mtree\n/etc/passwd\n')],
    ['text named rar', FileFormat.RAR, Buffer.from('not a rar')],
  ])('calls %s corrupt', async (_name, format, content) => {
    const result = await run({ inputs: [{ format, content }], outputFormat: FileFormat.ZIP });
    expect(result).toEqual({ ok: false, errorCode: FileErrorCode.SOURCE_CORRUPT });
  });

  it.each([FileFormat.TAR, FileFormat.TAR_GZ])(
    'opens a %s from before the format had a signature',
    async (format) => {
      const plain = await makeTar([{ name: 'old.txt', content: 'v7' }]);
      plain.fill(0, 257, 512);
      plain.write('        ', 148, 'latin1');
      const sum = plain.subarray(0, 512).reduce((total, byte) => total + byte, 0);
      plain.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
      const content = format === FileFormat.TAR ? plain : gzipSync(plain);
      const result = await run({ inputs: [{ format, content }], outputFormat: FileFormat.ZIP });
      expect(await unzipped(outputsOf(result)[0].path)).toEqual({ 'old.txt': 'v7' });
    },
  );

  it('calls a cut tar corrupt', async () => {
    const tarBytes = await makeTar([{ name: 'big', content: 'x'.repeat(4000) }]);
    const result = await run({
      inputs: [{ format: FileFormat.TAR, content: tarBytes.subarray(0, 1500) }],
      outputFormat: FileFormat.ZIP,
    });
    expect(result).toEqual({ ok: false, errorCode: FileErrorCode.SOURCE_CORRUPT });
  });

  it('stops at the entry limit', async () => {
    const result = await run({ ...zipOf(sample), limits: { maxEntries: 2 } });
    expect(result).toMatchObject({ errorParams: { limit: 'entries', got: 3 } });
  });

  it('stops a gzip bomb at the size limit', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.GZ, content: gzipSync(Buffer.alloc(8 * 1024 * 1024)) }],
      outputFormat: FileFormat.TXT,
      limits: { maxOutputBytes: 1024 * 1024, maxEntries: 10 },
    });
    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'unpackedBytes' },
    });
  });

  it('refuses a bomb ratio', async () => {
    const result = await run({
      inputs: [{ format: FileFormat.GZ, content: gzipSync(Buffer.alloc(12 * 1024 * 1024)) }],
      outputFormat: FileFormat.TXT,
      settings: { maxCompressionRatio: 100 },
    });
    expect(result).toMatchObject({ errorParams: { limit: 'compressionRatio' } });
  });

  it('obeys the switches', async () => {
    const off = await run({ ...zipOf(sample), settings: { enabled: false } });
    expect(off).toMatchObject({ errorCode: FileErrorCode.ENGINE_UNAVAILABLE });
    const noTar = await run({
      inputs: [{ format: FileFormat.ZIP, content: sample }],
      outputFormat: FileFormat.TAR,
      settings: { tarOutputEnabled: false },
    });
    expect(noTar).toMatchObject({ errorCode: FileErrorCode.UNSUPPORTED_FORMAT });
  });

  it('stops when cancelled', async () => {
    const result = await run({ ...zipOf(sample), signal: AbortSignal.abort() });
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.TIMEOUT });
  });

  it('makes hostile names safe on output', async () => {
    const result = await run(
      zipOf(
        rawZip([
          { name: 'CON.txt', content: '1' },
          { name: 'a:b?.txt. ', content: '2' },
          { name: 'x‮fdp.exe', content: '3' },
        ]),
      ),
    );
    expect(Object.keys(await unzipped(outputsOf(result)[0].path))).toEqual([
      '_CON.txt',
      'a_b_.txt',
      'xfdp.exe',
    ]);
  });

  it('keeps a file and a folder of the same name apart at any depth', () => {
    expect(uniqueNames(['d/a', 'D/A/b.txt', 'd/a/b.txt', 'd/a_/c', 'd/a_'])).toEqual([
      'd/a',
      'D/A_/b.txt',
      'd/a_/b (2).txt',
      'd/a_/c',
      'd/a_ (2)',
    ]);
  });

  it('stays quick on many deep names', () => {
    const names = Array.from({ length: 1000 }, (_, at) => `${String(at)}/${'a/'.repeat(2000)}f`);
    const started = cpuMs();
    expect(uniqueNames(names)).toEqual(names);
    expect(cpuMs() - started).toBeLessThan(10_000);
  });
});

describe('legacy entry names', () => {
  it.each([
    ['cp866', ['отчёт.txt', 'Привет мир.doc']],
    ['cp437', ['Müller Übersicht.txt', 'café.txt']],
    ['cp437', ['château pâtée.txt', 'préférée hâtée.txt']],
    ['shift_jis', ['報告書のまとめ.txt']],
    // Every second byte of these is an ASCII letter, and 表 ends in a backslash.
    ['shift_jis', ['データ表.txt']],
    ['shift_jis', ['テスト.txt', 'readme.txt']],
    ['cp862', ['שלום.txt']],
  ])('reads %s names', async (encoding, names) => {
    const content = rawZip(
      names.map((name) => ({ name: iconv.encode(name, encoding), content: 'x' })),
    );
    expect((await listing(content)).map((entry) => entry.name)).toEqual(names);
  });

  it('reads UTF-8 names whether or not the flag is set, and non-ASCII tar names', async () => {
    const zip = rawZip([{ name: 'ملف.txt' }, { name: '文件.txt', flags: 0x800 }]);
    expect((await listing(zip)).map((entry) => entry.name)).toEqual(['ملف.txt', '文件.txt']);
    const tarBytes = await makeTar([{ name: 'ملف.txt', content: 'x' }]);
    expect((await listing(tarBytes, FileFormat.TAR)).map((entry) => entry.name)).toEqual([
      'ملف.txt',
    ]);
  });
});
