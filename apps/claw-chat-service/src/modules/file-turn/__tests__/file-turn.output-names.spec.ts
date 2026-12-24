import { FileAction, FileOpType } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FILE_OUTPUT_WORDS } from '../constants/file-output-names.constants';
import { buildHarness, file, jobOf, reading } from './support/file-turn.harness';

const LOCALES = [
  'ar',
  'de',
  'en',
  'es',
  'fa',
  'fr',
  'hi',
  'it',
  'ja',
  'pt',
  'ru',
  'th',
  'zh',
] as const;

/** A file that is made from several files has no father to take its name from, so it is named for what it is. */
describe('the name of a file made from several files', () => {
  it('names a joined file "merged", not what the converter calls any document', async () => {
    const harness = buildHarness([file('a', 'lease.pdf'), file('b', 'annex.pdf')]);

    await harness.send(
      'join them',
      reading({
        action: FileAction.EDIT,
        outputFormats: ['pdf'],
        ops: [{ type: FileOpType.MERGE }],
      }),
      { fileIds: ['a', 'b'] },
    );

    expect(jobOf(harness)).toMatchObject({ outputName: 'merged' });
  });

  it.each(LOCALES)('names it in the language of the chat (%s)', async (language) => {
    const harness = buildHarness([file('a', 'lease.pdf'), file('b', 'annex.pdf')]);

    await harness.send(
      'join them',
      reading({
        action: FileAction.EDIT,
        outputFormats: ['pdf'],
        ops: [{ type: FileOpType.MERGE }],
        language,
      }),
      { fileIds: ['a', 'b'] },
    );

    expect(jobOf(harness)).toMatchObject({ outputName: FILE_OUTPUT_WORDS[language].merged });
  });

  it('names a pack of several files "archive"', async () => {
    const harness = buildHarness([file('a', 'one.docx'), file('b', 'two.docx')]);

    await harness.send(
      'zip them',
      reading({ action: FileAction.ARCHIVE, outputFormats: ['zip'] }),
      {
        fileIds: ['a', 'b'],
      },
    );

    expect(jobOf(harness)).toMatchObject({ outputName: 'archive' });
  });

  it('leaves the name of a pack of one file to the file', async () => {
    const harness = buildHarness([file('a', 'one.docx')]);

    await harness.send('zip it', reading({ action: FileAction.ARCHIVE, outputFormats: ['zip'] }), {
      fileIds: ['a'],
    });

    expect(jobOf(harness)).not.toHaveProperty('outputName');
  });
});

describe('the name of a translated file', () => {
  const translate = (language: string) =>
    reading({
      action: FileAction.EDIT,
      outputFormats: ['same'],
      ops: [{ type: FileOpType.TRANSLATE, targetLanguage: language }],
    });

  it('tells the languages apart: "stock-table-ar"', async () => {
    const harness = buildHarness([file('a', 'stock-table.xlsx')]);

    await harness.send('translate it to Arabic', translate('ar'), { fileIds: ['a'] });

    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({
      targetLanguage: 'ar',
      filename: 'stock-table-ar',
    });
  });

  it('keeps the whole name inside 255 characters, the language tag included', async () => {
    const harness = buildHarness([file('a', `${'x'.repeat(300)}.docx`)]);

    await harness.send('translate it to Portuguese', translate('pt-BR'), { fileIds: ['a'] });

    const { filename } = harness.generate.mock.calls.at(0)?.at(0) as { filename: string };
    expect(filename.length).toBeLessThanOrEqual(255);
    expect(filename.endsWith('-pt-BR')).toBe(true);
  });

  it('drops anything in a language tag that does not belong in a name', async () => {
    const harness = buildHarness([file('a', 'plan.docx')]);

    await harness.send('translate it', translate('f/r\\..'), { fileIds: ['a'] });

    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({ filename: 'plan-fr' });
  });
});
