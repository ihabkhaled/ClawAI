import {
  FileAction,
  type FileIntent,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { buildHarness, file, type Harness, reading } from './support/file-turn.harness';

// "Lock this Word file with 7711" is refused with an offer of PDF or ZIP. "zip then" asked for the password again.

const LOCK: FileOp = {
  type: FileOpType.PASSWORD,
  mode: FilePasswordMode.ADD,
  passwordRef: 'SECRET_1',
};

async function answered(words: string, answer: Partial<FileIntent>): Promise<Harness> {
  const harness = buildHarness([file('up-1', 'lease.docx')]);
  await harness.send(
    'lock this word file with password 7711',
    reading({
      action: FileAction.EDIT,
      sources: ['ATT1'],
      outputFormats: ['same'],
      ops: [LOCK],
    }),
    { fileIds: ['up-1'] },
  );
  expect(harness.transform).not.toHaveBeenCalled();
  await harness.send(words, reading({ sources: ['FILE1'], ...answer }));
  return harness;
}

describe('one of the offered types, picked in words only a model can read', () => {
  it.each([[LOCK], []])('is locked with the password of the first message (%#)', async (...ops) => {
    const { transform } = await answered('zip then, that is ok too', {
      action: FileAction.ARCHIVE,
      outputFormats: ['zip'],
      ops: ops.flat(),
    });
    expect(transform.mock.calls[0]?.[0]).toMatchObject({
      outputFormats: ['zip'],
      ops: [LOCK],
      secrets: { SECRET_1: '7711' },
    });
  });

  it('is another request when the type was never offered', async () => {
    const { transform } = await answered('just give me the text of it as txt', {
      action: FileAction.CONVERT,
      outputFormats: ['txt'],
      ops: [],
    });
    expect(transform.mock.calls.flatMap(([call]) => call.ops)).toStrictEqual([]);
  });
});
