import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

import {
  FileErrorCode,
  FileFormat,
  type FileJobResult,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';

import { lockNotes } from '../locked.utility';
import { runArchive, type RunOptions } from './fixtures';

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function run(options: RunOptions): Promise<FileJobResult> {
  const { result, dispose } = await runArchive(options);
  disposers.push(dispose);
  return result;
}

function has7Zip(): boolean {
  try {
    execFileSync('7zz', ['i'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const add: FileOp = { type: FileOpType.PASSWORD, mode: FilePasswordMode.ADD, passwordRef: 'new' };
const open: FileOp = {
  type: FileOpType.PASSWORD,
  mode: FilePasswordMode.REMOVE,
  passwordRef: 'old',
};
const note = { format: FileFormat.TXT, content: 'صباح الخير', name: 'ملاحظة.txt' };
const data = { format: FileFormat.CSV, content: 'a,b\n1,2\n', name: 'data.csv' };

describe('password jobs that need no program', () => {
  it.each([
    ['no secret was sent', { ops: [add], secrets: {} }, FileErrorCode.PASSWORD_REQUIRED],
    ['a line break', { ops: [add], secrets: { new: 'a\nb' } }, FileErrorCode.PASSWORD_REQUIRED],
    [
      'a zip takes only plain letters, digits and symbols',
      { ops: [add], secrets: { new: 'سر' } },
      FileErrorCode.PASSWORD_REQUIRED,
    ],
    [
      'a tar cannot carry one',
      { ops: [add], secrets: { new: 'p' }, outputFormat: FileFormat.TAR },
      FileErrorCode.UNSUPPORTED_FORMAT,
    ],
    [
      'a text file is not locked',
      { ops: [open], secrets: { old: 'p' } },
      FileErrorCode.UNSUPPORTED_SOURCE,
    ],
    [
      'far too long',
      { ops: [add], secrets: { new: 'p'.repeat(200) } },
      FileErrorCode.LIMIT_EXCEEDED,
    ],
  ])('refuses: %s', async (_name, patch, errorCode) => {
    const result = await run({ inputs: [note], outputFormat: FileFormat.ZIP, ...patch });
    expect(result).toMatchObject({ ok: false, errorCode });
  });

  it('says that a locked ZIP needs a program to open, and only then', () => {
    expect(lockNotes(FileFormat.ZIP, 'p')).toEqual({ info: { notes: ['zipLockNeedsProgram'] } });
    expect(lockNotes(FileFormat.SEVEN_Z, 'p')).toEqual({});
    expect(lockNotes(FileFormat.ZIP, null)).toEqual({});
  });
});

describe.skipIf(!has7Zip())('password jobs with 7-Zip', () => {
  const same = (password: string): Record<string, string> => ({ new: password, old: password });
  const secrets = same('p ss "x" $1');

  it.each([
    [FileFormat.ZIP, secrets],
    [FileFormat.SEVEN_Z, same('pä سر "x" $1')],
  ])('locks and opens a %s', async (format, keys) => {
    const locked = await run({
      inputs: [note, data],
      outputFormat: format,
      ops: [add],
      secrets: keys,
    });
    if (!locked.ok) {
      throw new Error(JSON.stringify(locked));
    }
    expect(locked).toMatchObject(lockNotes(format, 'p'));
    const content = await readFile(locked.outputs[0].path);
    expect(content.includes('صباح الخير')).toBe(false);
    const source = [{ format, content }];

    const shut = await run({ inputs: source, outputFormat: FileFormat.CSV });
    expect(shut).toMatchObject({ ok: false, errorCode: FileErrorCode.PASSWORD_REQUIRED });
    const wrong = await run({
      inputs: source,
      outputFormat: FileFormat.CSV,
      ops: [open],
      secrets: { old: 'nope' },
    });
    expect(wrong).toMatchObject({ ok: false, errorCode: FileErrorCode.WRONG_PASSWORD });

    const list = await run({
      inputs: source,
      outputFormat: FileFormat.JSON,
      ops: [open],
      secrets: keys,
    });
    const listing = JSON.parse(list.ok ? await readFile(list.outputs[0].path, 'utf8') : '{}') as {
      entries: { index: number; name: string }[];
    };
    expect(listing.entries.map(({ name }) => name).sort()).toEqual(['data.csv', 'ملاحظة.txt']);

    const index = listing.entries.find(({ name }) => name.endsWith('.txt'))?.index ?? 0;
    const taken = await run({
      inputs: source,
      outputFormat: FileFormat.TXT,
      ops: [open, { type: FileOpType.ENTRIES, include: [index] }],
      secrets: keys,
    });
    expect(taken.ok && (await readFile(taken.outputs[0].path, 'utf8'))).toBe('صباح الخير');
  });

  it('refuses a locked archive that unpacks past the limit', async () => {
    const big = { format: FileFormat.TXT, content: 'x'.repeat(200_000), name: 'big.txt' };
    const locked = await run({
      inputs: [big],
      outputFormat: FileFormat.ZIP,
      ops: [add],
      secrets,
    });
    const content = locked.ok ? await readFile(locked.outputs[0].path) : Buffer.alloc(0);
    const result = await run({
      inputs: [{ format: FileFormat.ZIP, content }],
      outputFormat: FileFormat.TXT,
      ops: [open],
      secrets,
      limits: { maxOutputBytes: 1000 },
    });
    expect(result).toMatchObject({ errorCode: FileErrorCode.LIMIT_EXCEEDED });
  });
});
