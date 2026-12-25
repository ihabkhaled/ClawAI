import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { FileErrorCode, FileFormat } from '@claw/shared-types';

import { buildFromSpec } from '../utilities/niche-build.utility';
import { buildNicheFile } from '../utilities/niche-file.utility';
import { parseXml } from '../utilities/xml.utility';
import { defaultNicheSettings } from './support-niche-settings';
import { cpuMs } from '../../../common/utilities/__tests__/cpu-time.fixtures';

const settings = { ...defaultNicheSettings(), epubEnabled: true, subtitlesEnabled: true };
const FORGED_LINE = 'x\r\nBEGIN:VEVENT\r\nSUMMARY:pwn';

async function made(format: FileFormat, spec: unknown): Promise<string> {
  return (await buildFromSpec(format, JSON.stringify(spec), settings)).bytes.toString('utf8');
}

/** A model writes the spec, and a model can be told what to write by a file the owner opened. */
describe('a value in a calendar, a contact or a subtitle cannot add structure to the file', () => {
  it('keeps one event and one card whatever line breaks the fields hold', async () => {
    const ics = await made(FileFormat.ICS, {
      events: [
        {
          title: FORGED_LINE,
          start: '2026-12-29T15:00',
          timeZone: 'UTC',
          location: FORGED_LINE,
          description: FORGED_LINE,
        },
      ],
    });
    expect(ics.match(/^BEGIN:VEVENT$/gmu)).toHaveLength(1);
    expect(ics.match(/^SUMMARY:/gmu)).toHaveLength(1);
    const vcf = await made(FileFormat.VCF, {
      contacts: [
        {
          fullName: FORGED_LINE,
          note: FORGED_LINE,
          address: FORGED_LINE,
          organization: 'o\nEND:VCARD',
        },
      ],
    });
    expect(vcf.match(/^BEGIN:VCARD$/gmu)).toHaveLength(1);
    expect(vcf.match(/^END:VCARD$/gmu)).toHaveLength(1);
  });

  it('writes a time zone only when the system knows it, and quotes one with a colon', async () => {
    const event = { title: 'a', start: '2026-12-29T15:00', recurrence: { frequency: 'WEEKLY' } };
    const zoned = (timeZone: string) => made(FileFormat.ICS, { events: [{ ...event, timeZone }] });
    await expect(zoned('UTC\r\nBEGIN:VEVENT')).rejects.toBeDefined();
    await expect(zoned('+05:00')).resolves.toContain('TZID="+05:00"');
  });

  it('does not spend minutes on the clock changes of the years 0001 to 9999', async () => {
    const weekly = (start: string) => ({
      title: 'a',
      start,
      timeZone: 'Africa/Cairo',
      recurrence: { frequency: 'WEEKLY' },
    });
    const started = cpuMs();

    const ics = await made(FileFormat.ICS, {
      events: [weekly('0001-01-03T10:00'), weekly('9999-12-01T10:00')],
    });

    expect(cpuMs() - started).toBeLessThan(5000);
    expect(ics).toContain('BEGIN:VTIMEZONE');
    expect(ics.match(/^BEGIN:VEVENT$/gmu)).toHaveLength(2);
  });

  it('keeps a cue from forging another one', async () => {
    const text = 'hello\n\n2\n00:00:05,000 --> 00:00:06,000\nforged\n\nNOTE x';
    for (const format of [FileFormat.SRT, FileFormat.VTT]) {
      const file = await made(format, { cues: [{ startMs: 0, endMs: 1000, text }] });
      expect(file.split('-->')).toHaveLength(2);
      // A blank line ends a cue: the text must not hold one.
      expect(file.trim().split(/\n\n/u)).toHaveLength(format === FileFormat.VTT ? 2 : 1);
    }
  });
});

describe('a LaTeX source never reads a file or runs a command', () => {
  const tex = (blocks: unknown[], title?: string) => made(FileFormat.TEX, { title, blocks });

  it('writes text as text', async () => {
    const source = await tex(
      [
        {
          kind: 'paragraph',
          text: '\\input{/etc/hosts} \\write18{id} % } \\end{document} \\verb|x|',
        },
      ],
      '}\\input{/etc/hosts}',
    );
    expect(source).not.toMatch(/\\input|\\write18|\\verb/u);
    expect(source.match(/\\end\{document\}/gu)).toHaveLength(1);
  });

  it.each([
    '\\input{/etc/hosts}',
    'x} \\end{document} \\write18{id}',
    '\\csname input\\endcsname',
    '\\text{\\input{f}}',
    '\\def\\a{b}',
    '\\href{javascript:x}{y}',
    '$$',
    'x%',
  ])('refuses the equation %s', async (math) => {
    await expect(tex([{ kind: 'equation', math }])).rejects.toBeDefined();
  });
});

describe('a book holds no script and fetches nothing', () => {
  it('turns a script, a bad link and a picture into text', async () => {
    const built = await buildFromSpec(
      FileFormat.EPUB,
      JSON.stringify({
        title: '</dc:title><x/>',
        language: 'en',
        chapters: [
          {
            title: '<script>',
            markdown:
              '[x](javascript:alert(1)) ![i](https://c.example/p.png) <b onclick=1>z</b> `</code>`',
          },
        ],
      }),
      settings,
    );
    const zip = await JSZip.loadAsync(built.bytes);
    const parts = await Promise.all(
      Object.keys(zip.files).map(async (name) => (await zip.file(name)?.async('string')) ?? ''),
    );
    const pages = parts.join('\n');
    expect(pages).not.toMatch(/<script|<img|<b |href="javascript/iu);
    expect(pages).not.toContain('<x/>');
  });

  it('refuses a text with far more headings than chapters instead of failing on it', async () => {
    const result = await buildNicheFile({
      input: FileFormat.MD,
      output: FileFormat.EPUB,
      bytes: Buffer.from('# h\n'.repeat(200_000)),
      values: { ...settings, maxInputBytes: 4_000_000 },
    });
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.LIMIT_EXCEEDED });
  }, 60_000);
});

describe('an RTF file and a LaTeX text that are built to be slow', () => {
  const SOON_MS = 5000;
  const rtf = (body: string): Promise<unknown> =>
    buildNicheFile({
      input: FileFormat.RTF,
      output: FileFormat.TXT,
      bytes: Buffer.from(`{\\rtf1\\ansi ${body}}`, 'latin1'),
      values: settings,
    });

  it.each([
    [
      'a huge count of characters to skip after every \\u',
      '\\uc9999999999 \\u65 abc'.repeat(200_000),
    ],
    ['500,000 groups each with its own \\uc', '{\\uc5 \\u65 xyz}'.repeat(500_000)],
    ['2,000,000 table cells before one word', `${'\\cell'.repeat(2_000_000)} x`],
    ['5,000,000 open braces', '{'.repeat(5_000_000)],
  ])(
    'reads %s soon',
    async (_name, body) => {
      const started = cpuMs();

      await rtf(body);

      expect(cpuMs() - started).toBeLessThan(SOON_MS);
    },
    30_000,
  );

  it.each([
    ['a letter then 190,000 dashes then an Arabic one', `a${'-'.repeat(190_000)}ع`],
    ['190,000 letters each followed by a dash', `${'a-'.repeat(95_000)}ع`],
    ['190,000 combining marks after a letter', `a${'\u0301'.repeat(190_000)}`],
  ])(
    'sets %s soon, in either direction',
    async (_name, text) => {
      const started = cpuMs();

      for (const language of ['ar', 'en']) {
        await made(FileFormat.TEX, {
          language,
          blocks: [{ kind: 'paragraph', text }],
        });
      }

      expect(cpuMs() - started).toBeLessThan(SOON_MS);
    },
    30_000,
  );
});

/** The XML parts of an office or book file are read with this one parser. */
describe('bad XML in a part refuses the whole file', () => {
  const GOOD = '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>a</p></body></html>';

  it.each([
    ['a tag left open', '<a><b></a>'],
    ['nothing closed', '<a>'],
    ['a second root', '<a/><b/>'],
    ['text after the root', '<a/>tail'],
    ['an entity nobody declared', '<a>&nope;</a>'],
    ['an attribute said twice', '<a b="1" b="2"/>'],
    ['a prefix nobody declared', '<a><zz:x/></a>'],
    ['nothing at all', ''],
    ['an external entity', '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>'],
    ['an external subset with rules', '<!DOCTYPE a [<!ATTLIST a b CDATA "1">]><a/>'],
  ])('%s', (_name, source) => {
    expect(() => parseXml(source)).toThrow(
      expect.objectContaining({ code: FileErrorCode.SOURCE_CORRUPT }) as Error,
    );
  });

  it.each([
    ['as written', GOOD],
    ['with a plain DOCTYPE', `<!DOCTYPE html>${GOOD}`],
    [
      'with the XHTML 1.1 DOCTYPE',
      `<?xml version="1.0"?><!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">${GOOD}`,
    ],
  ])('reads a good part %s', (_name, source) => {
    expect(parseXml(source).localName).toBe('html');
  });
});
