import { FileFormat } from '@claw/shared-types';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { NicheReason } from '../enums/niche.enums';
import { buildFromSpec, buildFromText } from '../utilities/niche-build.utility';
import { defaultNicheSettings } from './support-niche-settings';

const settings = defaultNicheSettings();

const fromSpec = async (format: FileFormat, spec: object): Promise<string> =>
  (await buildFromSpec(format, JSON.stringify(spec), settings)).bytes.toString('utf8');

const fromText = async (format: FileFormat, text: string, input?: FileFormat): Promise<Buffer> =>
  (await buildFromText(format, Buffer.from(text), settings, input)).bytes;

async function part(bytes: Buffer, path: string): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  return (await zip.file(path)?.async('string')) ?? '';
}

const REPORT =
  '# Plan\n\nWe **leave**.\n\n- Water\n\n| City | Nights |\n| --- | --- |\n| Aswan | 2 |\n';
const ARABIC =
  '# خطة\n\nنسافر **الجمعة**.\n\n| المدينة | الليالي |\n| --- | --- |\n| أسوان | 2 |\n';

describe('Markdown laid out as a document', () => {
  it('becomes headings, lists and tables in ODT', async () => {
    const xml = await part(await fromText(FileFormat.ODT, REPORT), 'content.xml');
    expect(xml).toMatch(/<text:h [^>]*text:outline-level="1">Plan<\/text:h>/u);
    expect(xml).toContain('<text:span text:style-name="Tb">leave</text:span>');
    expect(xml).toMatch(/<text:list [^>]*><text:list-item>/u);
    expect(xml).toContain('<table:table-header-rows>');
    expect(xml).not.toMatch(/\*\*|\| ---/u);
  });

  it('becomes headings, bold text and tables in RTF', async () => {
    const text = (await fromText(FileFormat.RTF, REPORT)).toString('ascii');
    expect(text).toContain(String.raw`\outlinelevel0`);
    expect(text).toMatch(/\\b\\ab[^{}]* leave\}/u);
    expect(text).toContain(String.raw`\trhdr`);
    expect(text).not.toMatch(/\*\*|\| ---/u);
  });

  it('keeps the signs of a plain text file', async () => {
    const xml = await part(
      await fromText(FileFormat.ODT, '# 5\n*stars*', FileFormat.TXT),
      'content.xml',
    );
    expect(xml).not.toContain('<text:h');
    expect(xml).toContain('*stars*');
  });

  it('puts right-to-left text on the right in ODT', async () => {
    const xml = await part(await fromText(FileFormat.ODT, ARABIC), 'content.xml');
    // LibreOffice reads "start" as the left side, whatever the writing mode says.
    for (const style of ['Heading1-rl', 'Text-rl', 'Item-rl', 'CellNONE-rl']) {
      const [, properties] = xml.split(`style:name="${style}"`);
      expect(properties?.split('/>')[0]).toContain('fo:text-align="right"');
    }
    expect(xml).toContain('<text:p text:style-name="Text-rl">نسافر');
  });

  it('gives right-to-left letters the bold and size of an RTF run', async () => {
    const text = (await fromText(FileFormat.RTF, ARABIC)).toString('ascii');
    // The words after \rtlch are the ones that count for Arabic letters.
    expect(text).toMatch(/\\rtlch\\b\\ab\\fs40\\afs40 \\u1582/u);
    expect(text).toMatch(/\\rtlch\\b\\ab \\u1575/u);
  });
});

describe('books', () => {
  it('starts a chapter at each heading under the title', async () => {
    const bytes = await fromText(FileFormat.EPUB, '# Book\n\nHi\n\n## One\n\na\n\n## Two\n\nb\n');
    const contents = await part(bytes, 'OEBPS/nav.xhtml');
    expect(contents.match(/<li>/gu)).toHaveLength(3);
    expect(await part(bytes, 'OEBPS/chapter-2.xhtml')).toContain('<h2>One</h2>');
  });

  it('keeps web links and drops links to files that are not in the book', async () => {
    const text = '# B\n\n[club](https://example.com) and [next](chapter2.md) and [up](#top)\n';
    const page = await part(await fromText(FileFormat.EPUB, text), 'OEBPS/chapter-1.xhtml');
    expect(page.match(/<a /gu)).toHaveLength(1);
    expect(page).toContain('and next and up');
  });

  it('tags the language its letters show, and none it only guesses', async () => {
    const languageOf = async (text: string): Promise<string | undefined> =>
      /<dc:language>([^<]*)</u.exec(
        await part(await fromText(FileFormat.EPUB, text), 'OEBPS/content.opf'),
      )?.[1];
    expect(await languageOf('# حكاية\n\nنص')).toBe('ar');
    expect(await languageOf('# Une histoire\n\ntexte')).toBe('und');
  });
});

describe('TeX', () => {
  const paragraph = (text: string, language: string): object => ({
    language,
    blocks: [{ kind: 'paragraph', text }],
  });

  it('sets an Arabic document from right to left, with English words in their own order', async () => {
    const tex = await fromSpec(FileFormat.TEX, paragraph('شرح Open Source 100% بسيط', 'ar'));
    expect(tex).toContain(String.raw`\setRTL`);
    expect(tex).toContain(String.raw`شرح \LRE{Open Source 100\%} بسيط`);
    expect(tex).toContain('Compile with XeLaTeX.');
  });

  it('turns an Arabic phrase inside an English document only', async () => {
    const tex = await fromSpec(FileFormat.TEX, paragraph('People say صباح الخير first', 'en'));
    expect(tex).not.toContain(String.raw`\setRTL`);
    expect(tex).toContain(String.raw`say \RLE{صباح الخير} first`);
  });

  it('names a font that has the letters', async () => {
    expect(await fromSpec(FileFormat.TEX, paragraph('Привет', 'ru'))).toContain(
      String.raw`\setmainfont`,
    );
    const plain = await fromSpec(FileFormat.TEX, paragraph('Hello', 'en'));
    expect(plain).not.toMatch(/setmainfont|bidi/u);
  });
});

describe('calendar series', () => {
  const series = async (event: object): Promise<string> =>
    fromSpec(FileFormat.ICS, { events: [{ title: 'x', timeZone: 'Africa/Cairo', ...event }] });

  it('starts on the first day the series names', async () => {
    const recurrence = { frequency: 'WEEKLY', byDay: ['TU', 'TH'], count: 3 };
    // 1 January 2027 is a Friday.
    const ics = await series({ start: '2027-01-01T08:00', recurrence });
    expect(ics).toContain('DTSTART;TZID=Africa/Cairo:20270105T080000');
    expect(ics).toContain('DTEND;TZID=Africa/Cairo:20270105T090000');
  });

  it('takes "the first Monday of the month", and refuses it for a week', async () => {
    const start = '2027-01-01T08:00';
    const monthly = { frequency: 'MONTHLY', byDay: ['1MO'] };
    const ics = await series({ start, recurrence: monthly });
    expect(ics).toContain('DTSTART;TZID=Africa/Cairo:20270104T080000');
    expect(ics).toContain('BYDAY=1MO');
    await expect(
      series({ start, recurrence: { ...monthly, frequency: 'WEEKLY' } }),
    ).rejects.toMatchObject({ params: { reason: NicheReason.INVALID_SPEC } });
  });

  it('writes out the clock changes of a zone that follows no yearly rule', async () => {
    // Morocco moved its clocks around Ramadan in these years. Past years only: what a country does next changes
    // between two releases of the time zone data (2026e ended these changes), so the count would depend on Node.
    const recurrence = { frequency: 'MONTHLY', count: 72 };
    const ics = await series({
      start: '2019-01-15T09:00',
      timeZone: 'Africa/Casablanca',
      recurrence,
    });
    const zone = ics.slice(0, ics.indexOf('END:VTIMEZONE'));
    expect(zone).not.toContain('RRULE');
    expect(zone.match(/BEGIN:(?:STANDARD|DAYLIGHT)/gu)?.length).toBeGreaterThan(10);
  });

  it('starts the zone before a January event, and quotes a zone that is an offset', async () => {
    const recurrence = { frequency: 'DAILY', count: 2 };
    const start = '2027-01-04T18:00';
    const ics = await series({ start, timeZone: 'America/New_York', recurrence });
    expect(ics).toMatch(/BEGIN:STANDARD\r\nDTSTART:2026/u);
    expect(await series({ start, timeZone: '+03:00', recurrence })).toContain(
      'DTSTART;TZID="+03:00":20270104T180000',
    );
  });
});
