import { FileEngineId, FileFormat, type FileJobResult } from '@claw/shared-types';
import { readFile } from 'node:fs/promises';

import { testJob } from '../../../core/testing/job.fixture';
import { officeEditEngine } from '../office-edit.engine';
import { readPackage } from '../utilities/package.utility';
import { docx, run, zipOf } from './office.fixture';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

/** Small Word files that would take a book of gigabytes, or hours, to write. */
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
// The attacks took from half a minute to forever.
const SOON_MS = 5000;

async function book(
  body: string,
  extra: Record<string, string>,
): Promise<{ result: FileJobResult; text: string; ms: number }> {
  const { job, dispose } = await testJob({
    engine: FileEngineId.OFFICE_EDIT,
    inputs: [{ format: FileFormat.DOCX, content: await zipOf(docx(body, extra)) }],
    outputFormat: FileFormat.EPUB,
  });
  const start = cpuMs();
  const result = await officeEditEngine.run(job);
  const ms = cpuMs() - start;
  let text = '';
  if (result.ok) {
    const parts = await readPackage(await readFile(result.outputs[0].path), {
      maxEntries: 1000,
      maxInflatedBytes: 100_000_000,
    });
    text = [...parts].map(([, bytes]) => bytes.toString('utf8')).join('\n');
  }
  await dispose();
  return { result, text, ms };
}

const reference = (id: number): string => `<w:r><w:footnoteReference w:id="${String(id)}"/></w:r>`;
const footnotes = (notes: readonly string[]): Record<string, string> => ({
  'word/footnotes.xml': `<w:footnotes xmlns:w="${W}">${notes
    .map((note, index) => `<w:footnote w:id="${String(index)}"><w:p>${note}</w:p></w:footnote>`)
    .join('')}</w:footnotes>`,
});

describe('footnotes that point at footnotes', () => {
  it('shows each note once, however often others point at it', async () => {
    const levels = 40;
    const notes = Array.from({ length: levels }, (_, index) =>
      index === levels - 1
        ? run('the last note')
        : run(`note ${String(index)}`) + reference(index + 1) + reference(index + 1),
    );
    const { result, text } = await book(
      `<w:p>${run('Text')}${reference(0)}</w:p>`,
      footnotes(notes),
    );
    expect(result).toMatchObject({ ok: true });
    expect(text.split('the last note')).toHaveLength(2);
  });

  it('reads a note that points at itself', async () => {
    const { result, text } = await book(
      `<w:p>${run('Text')}${reference(0)}</w:p>`,
      footnotes([run('a circle') + reference(0)]),
    );
    expect(result).toMatchObject({ ok: true });
    expect(text.split('a circle')).toHaveLength(2);
  });

  it('gives every later mark of a note the number of that note', async () => {
    const { text } = await book(
      `<w:p>${run('One')}${reference(0)}${run('two')}${reference(1)}${run('again')}${reference(0)}</w:p>`,
      footnotes([run('first'), run('second')]),
    );
    expect(text).toContain('again<sup>1</sup>');
    expect(text).toContain('href="#n2"');
  });
});

it('follows a very long chain of styles, and one that goes in a circle', async () => {
  const count = 6000;
  const styles = Array.from(
    { length: count },
    (_, index) =>
      `<w:style w:styleId="s${String(index)}"><w:name w:val="n${String(index)}"/><w:basedOn w:val="s${String((index + 1) % count)}"/>${
        index === count - 1 ? '<w:rPr><w:b/></w:rPr>' : ''
      }</w:style>`,
  );
  const { result, text, ms } = await book(
    `<w:p><w:r><w:rPr><w:rStyle w:val="s0"/></w:rPr><w:t>strong</w:t></w:r></w:p>`,
    { 'word/styles.xml': `<w:styles xmlns:w="${W}">${styles.join('')}</w:styles>` },
  );
  expect(result).toMatchObject({ ok: true });
  expect(text).toContain('<strong>strong</strong>');
  expect(ms).toBeLessThan(SOON_MS);
});

it('numbers thousands of items in thousands of lists', async () => {
  const count = 6000;
  const numbers = Array.from(
    { length: count },
    (_, index) => `<w:num w:numId="${String(index)}"><w:abstractNumId w:val="0"/></w:num>`,
  );
  const levels = Array.from(
    { length: 1000 },
    (_, index) => `<w:lvl w:ilvl="${String(index)}"><w:numFmt w:val="decimal"/></w:lvl>`,
  );
  const items = Array.from(
    { length: count },
    (_, index) =>
      `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${String(index)}"/></w:numPr></w:pPr>${run('item')}</w:p>`,
  );
  const { result, ms } = await book(items.join(''), {
    'word/numbering.xml': `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0">${levels.join('')}</w:abstractNum>${numbers.join('')}</w:numbering>`,
  });
  expect(result).toMatchObject({ ok: true });
  expect(ms).toBeLessThan(SOON_MS);
});
