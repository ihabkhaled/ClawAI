import { FileAction, type FileOp, FileOpType, FilePasswordMode } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { NAMES_A_CHANGE_PATTERN } from '../constants/wording-change.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import { buildHarness, file, type HarnessOptions, reading } from './support/file-turn.harness';

// The model read the type and the lock, and said nothing of the words that were to change too.

const LOCK: FileOp = {
  type: FileOpType.PASSWORD,
  mode: FilePasswordMode.ADD,
  passwordRef: 'SECRET_1',
};

function send(
  name: string,
  words: string,
  intent: Parameters<typeof reading>[0],
  options: HarnessOptions = {},
): { harness: ReturnType<typeof buildHarness>; outcome: Promise<unknown> } {
  const harness = buildHarness([file('up-1', name)], options);
  const outcome = harness.send(words, reading({ sources: ['ATT1'], ...intent }), {
    fileIds: ['up-1'],
  });
  return { harness, outcome };
}

describe('a change of the words that the reading left out', () => {
  it('is made before a PDF is locked', async () => {
    const { outcome } = send(
      'invoice.pdf',
      'change the amount to 5,000 and lock it with password Tiger-77',
      { action: FileAction.EDIT, outputFormats: ['same'], ops: [LOCK] },
      { planner: '{"only_convert":false}' },
    );
    expect(await outcome).toMatchObject({
      kind: FileTurnOutcomeKind.WORK,
      work: { format: 'PDF', finish: { ops: [LOCK] } },
    });
  });

  it('is said to be left as it was when no helper model could answer', async () => {
    const intent = { action: FileAction.EDIT, outputFormats: ['same'], ops: [LOCK] };
    const named = send(
      'invoice.pdf',
      'change the amount to 5,000 and lock it with password Tiger-77',
      intent,
    );
    expect(await named.outcome).toMatchObject({
      kind: FileTurnOutcomeKind.REPLY,
      reply: { response: { content: expect.stringContaining('was not changed') } },
    });
    expect(named.harness.transform).toHaveBeenCalledOnce();
    const plain = send('invoice.pdf', 'lock it with password Tiger-77', intent);
    expect(JSON.stringify(await plain.outcome)).not.toContain('was not changed');
  });

  it('is asked about once, and costs nothing where no change is named', async () => {
    const plain = send('invoice.pdf', 'lock it with password Tiger-77', {
      action: FileAction.EDIT,
      outputFormats: ['same'],
      ops: [LOCK],
    });
    await plain.outcome;
    expect(plain.harness.askPlanner).not.toHaveBeenCalled();
  });

  it('is asked about when the model left the answer open and no verb gives it away', async () => {
    const intent = { action: FileAction.EDIT, outputFormats: ['same'], ops: [LOCK] };
    const words = 'the amount is 5,000 now, lock with password Tiger-77';
    const unsure = send(
      'invoice.pdf',
      words,
      { ...intent, mayChangeWords: true },
      { planner: '{"only_convert":false}' },
    );
    expect(await unsure.outcome).toMatchObject({
      kind: FileTurnOutcomeKind.WORK,
      work: { finish: { ops: [LOCK] } },
    });
    expect(unsure.harness.askPlanner).toHaveBeenCalledOnce();
    const said = send('invoice.pdf', words, intent);
    await said.outcome;
    expect(said.harness.askPlanner).not.toHaveBeenCalled();
  });

  it('is asked about for a pack too, and never for a plain pack or for opening one', async () => {
    const pack = { action: FileAction.ARCHIVE, outputFormats: ['zip'], ops: [] };
    const unsure = send(
      'members.csv',
      'Karim is 20 now and zip it',
      { ...pack, mayChangeWords: true },
      { planner: '{"only_convert":false}' },
    );
    await unsure.outcome;
    expect(unsure.harness.askPlanner).toHaveBeenCalled();

    const plain = send('members.csv', 'zip it', pack);
    await plain.outcome;
    expect(plain.harness.askPlanner).not.toHaveBeenCalled();

    const opens = send('project.zip', 'unzip it', {
      action: FileAction.ARCHIVE,
      outputFormats: ['same'],
      ops: [],
      mayChangeWords: true,
    });
    await opens.outcome;
    // Its own reading of the archive is another question; the one about the words is not asked.
    expect(opens.harness.askPlanner.mock.calls.join(' ')).not.toContain('Say whether the request');
  });

  it.each([
    'change the amount to 5,000 and lock it',
    'replace Cairo with Giza, pdf',
    'غير السعر ل 4600 واعمله pdf',
    'وعدل العنوان',
    'ändere den Titel und mach pdf',
    'cambia el título y dame pdf',
    'remplace Paris par Lyon, en pdf',
    'cambia il titolo e fai pdf',
    'mude o título e faça pdf',
    'عنوان را تغییر بده',
    'शीर्षक बदल दो और pdf बनाओ',
    'タイトルを変更してPDFにして',
    '把标题改成总结，然后转PDF',
    'измени заголовок и сделай pdf',
    'เปลี่ยนชื่อเรื่องแล้วทำเป็น pdf',
  ])('is seen in: %s', (words) => {
    expect(NAMES_A_CHANGE_PATTERN.test(words)).toBe(true);
  });

  it.each([
    'change it to pdf',
    'change this file to word',
    'change the password to SECRET_1',
    'change the format to png',
    'pdf please, first page',
    'غير الباسورد',
    'exchange rates as pdf',
    'an updated pdf',
  ])('is not seen in: %s', (words) => {
    expect(NAMES_A_CHANGE_PATTERN.test(words)).toBe(false);
  });

  it('reads a hostile message in no time', () => {
    const started = performance.now();
    NAMES_A_CHANGE_PATTERN.test('change the '.repeat(50_000));
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
