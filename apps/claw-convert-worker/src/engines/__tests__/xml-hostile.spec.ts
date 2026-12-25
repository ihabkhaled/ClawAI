import { readFile } from 'node:fs/promises';

import { FileEngineId, FileErrorCode, FileFormat, FileOpType } from '@claw/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

import { testJob } from '../../core/testing/job.fixture';
import { compareEngine } from '../compare';
import { imageEngine } from '../image';
import { docx, edit, run, zipOf } from '../office-edit/__tests__/office.fixture';
import { parseXml } from '../office-edit/utilities/xml.utility';

/**
 * Bad and hostile XML in a file a user uploads, sent through the engines' own `run`. The XML reader
 * reports problems by level, and which level fails is ours to say: an upgrade of the reader must not
 * quietly turn a refusal into an accepted file.
 */
const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

const HOSTILE: readonly (readonly [string, (good: string) => string])[] = [
  ['a tag left open', (good) => good.slice(0, good.lastIndexOf('</'))],
  ['tags that do not match', (good) => good.replace(/<\/([\w:]+)>/u, '</other>')],
  ['a second root', (good) => `${good}<second/>`],
  ['text after the root', (good) => `${good}tail`],
  ['an entity nobody declared', (good) => good.replace(/>(?=<\/)/u, '>&nope;')],
  [
    'an attribute said twice',
    (good) => good.replace(/<([\w:]+)(?=[^?!]*?\/?>)/u, '<$1 a="1" a="2"'),
  ],
  ['a prefix nobody declared', (good) => good.replace(/>(?=<\/)/u, '><zz:x/>')],
];

const XXE = '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]>';
const BOMB = `<!DOCTYPE a [<!ENTITY x "xxxxxxxxxx"><!ENTITY y "${'&x;'.repeat(10)}">]>`;

describe('SVG', () => {
  const GOOD =
    '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><g><rect width="9" height="9"/></g></svg>';

  async function convert(content: string, outputFormat = FileFormat.PNG) {
    const made = await testJob({
      engine: FileEngineId.IMAGE,
      inputs: [{ format: FileFormat.SVG, content }],
      outputFormat,
    });
    disposers.push(made.dispose);
    return imageEngine.run(made.job);
  }

  const codeOf = async (content: string): Promise<string> => {
    const result = await convert(content);
    return result.ok ? 'ok' : result.errorCode;
  };

  it.each(HOSTILE)('refuses %s', async (_name, break_) => {
    const broken = break_(GOOD);
    expect(broken).not.toBe(GOOD);
    expect(await codeOf(broken)).toBe(FileErrorCode.SOURCE_CORRUPT);
  });

  it.each([
    ['an external entity', XXE],
    ['an entity bomb', BOMB],
  ])('refuses %s', async (_name, doctype) => {
    expect(await codeOf(`${doctype}${GOOD}`)).toBe(FileErrorCode.REFUSED_UNSAFE);
  });

  it.each([
    ['as written', GOOD],
    [
      'with a byte order mark and a plain DOCTYPE',
      `\uFEFF<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">${GOOD}`,
    ],
    ['without a namespace', GOOD.replace(' xmlns="http://www.w3.org/2000/svg"', '')],
  ])('accepts a good drawing %s', async (_name, source) => {
    const result = await convert(source, FileFormat.SVG);
    if (!result.ok) {
      throw new Error(result.errorCode);
    }
    const written = await readFile(result.outputs[0].path, 'utf8');
    expect(written.match(/ xmlns="/gu)).toHaveLength(1);
    expect(await codeOf(source)).toBe('ok');
  });
});

const PARAGRAPH = `<w:p>${run('Price 5')}</w:p>`;
const PART = docx(PARAGRAPH)['word/document.xml'] as string;
/** Put after the XML declaration, where a DOCTYPE may stand. */
const withDoctype = (doctype: string): string => PART.replace('?>', `?>${doctype}`);
const BROKEN_PARTS: readonly (readonly [string, string])[] = [
  ...HOSTILE.map(([name, break_]) => [name, break_(PART)] as const),
  ['an external entity', withDoctype(XXE)],
  ['an entity bomb', withDoctype(BOMB)],
  ['a plain DOCTYPE', withDoctype('<!DOCTYPE w:document>')],
  ['a NUL byte', `${PART}\u0000`],
];

async function packed(part: string): Promise<Buffer> {
  return zipOf({ ...docx(PARAGRAPH), 'word/document.xml': part });
}

describe('office edit', () => {
  async function change(part: string) {
    const done = await edit({
      format: FileFormat.DOCX,
      content: await packed(part),
      operations: [{ kind: 'replace_text', find: 'Price', replace: 'Cost' }],
    });
    disposers.push(done.dispose);
    return done;
  }

  it.each(BROKEN_PARTS)('refuses %s as a corrupt file', async (_name, part) => {
    expect(part).not.toBe(PART);
    const { result } = await change(part);
    expect(result.ok ? 'ok' : result.errorCode).toBe(FileErrorCode.SOURCE_CORRUPT);
  });

  it('edits a good file', async () => {
    const { result, parts } = await change(PART);
    expect(result.ok).toBe(true);
    expect(parts.get('word/document.xml')?.toString('utf8')).toContain('Cost 5');
  });

  // The reader has always taken a lone `&` as the character itself; it expands nothing.
  it('reads a lone ampersand as text', () => {
    expect(parseXml(Buffer.from('<a>a & b</a>')).documentElement?.textContent).toBe('a & b');
  });

  it('keeps the line and paragraph separators of the user, and reads CR LF as one line end', () => {
    const root = parseXml(Buffer.from('<a>x\r\ny\rz\u0085\u2028\u2029</a>')).documentElement;
    expect(root?.textContent).toBe('x\ny\nz\u0085\u2028\u2029');
  });
});

describe('compare', () => {
  async function against(part: string) {
    const made = await testJob({
      engine: FileEngineId.COMPARE,
      inputs: [
        { format: FileFormat.DOCX, content: await packed(PART) },
        { format: FileFormat.DOCX, content: await packed(part) },
      ],
      outputFormat: FileFormat.JSON,
      ops: [{ type: FileOpType.COMPARE }],
    });
    disposers.push(made.dispose);
    return compareEngine.run(made.job);
  }

  it.each(BROKEN_PARTS)('refuses %s as a corrupt file', async (_name, part) => {
    const result = await against(part);
    expect(result.ok ? 'ok' : result.errorCode).toBe(FileErrorCode.SOURCE_CORRUPT);
  });

  it('compares two good files', async () => {
    expect((await against(PART.replace('Price 5', 'Price 6'))).ok).toBe(true);
  });
});
