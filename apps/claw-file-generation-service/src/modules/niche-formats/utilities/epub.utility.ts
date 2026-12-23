import { createHash } from 'node:crypto';

import MarkdownIt from 'markdown-it';

import type { DocumentBlock } from '../../file-generation/types/markdown-document.types';
import {
  blockText,
  parseMarkdownDocument,
  safeHref,
} from '../../file-generation/utilities/markdown-document.utility';
import { keepWrittenLines } from '../../file-generation/utilities/markdown-lines.utility';
import { repairPipeTables } from '../../file-generation/utilities/pipe-table.utility';
import { EPUB_MIMETYPE, UNTITLED_MAX_CHARS } from '../constants/niche.constants';
import { NicheError } from '../errors/niche.error';
import type {
  Book,
  BookChapter,
  ChapterHeading,
  NicheBuild,
  ZipBounds,
  ZipPart,
} from '../types/niche.types';
import { textLanguage } from './text-document.utility';
import { assertCount, cleanText, isRtlLanguage } from './text.utility';
import { childElements, elementsNamed, escapeXml, parseXml } from './xml.utility';
import { openZip, writeZip } from './zip.utility';

/** Raw HTML and images are off: no script and no remote resource can reach the book. */
function bookParser(): InstanceType<typeof MarkdownIt> {
  const parser = new MarkdownIt({ html: false, xhtmlOut: true, linkify: false }).disable('image');
  keepWrittenLines(parser);
  keepOutsideLinks(parser);
  return parser;
}

/** A link to another file of the writer, or to a heading, leads nowhere in the book: its text stays. */
function keepOutsideLinks(markdown: InstanceType<typeof MarkdownIt>): void {
  markdown.core.ruler.push('claw_links', (state) => {
    for (const token of state.tokens) {
      const open: boolean[] = [];
      token.children =
        token.children?.filter((child) => {
          if (child.type === 'link_open') {
            open.push(safeHref(String(child.attrGet('href') ?? '')) !== null);
            return open.at(-1);
          }
          return child.type === 'link_close' ? open.pop() : true;
        }) ?? null;
    }
  });
}

/** The words of a block's first line. */
function blockTitle(block: DocumentBlock | undefined): string {
  return block === undefined ? '' : (blockText(block).split('\n')[0] ?? '').trim();
}

function page(book: Book, title: string, body: string): string {
  const language = escapeXml(book.language);
  const direction = isRtlLanguage(book.language) ? ' dir="rtl"' : '';
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n' +
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" ' +
    `lang="${language}" xml:lang="${language}"${direction}>\n` +
    `<head><title>${escapeXml(title)}</title></head>\n<body>\n${body}\n</body>\n</html>\n`
  );
}

function chapterPart(book: Book, chapter: BookChapter, index: number): ZipPart {
  const text = repairPipeTables(cleanText(chapter.markdown));
  // The title is written above a chapter that does not open with it.
  const opening = blockTitle(parseMarkdownDocument(text)[0]);
  const opens = opening.startsWith(chapter.title.replace(/…$/u, ''));
  const heading = opens ? '' : `<h1>${escapeXml(chapter.title)}</h1>\n`;
  return {
    path: `OEBPS/chapter-${String(index + 1)}.xhtml`,
    content: page(book, chapter.title, `${heading}${bookParser().render(text)}`),
  };
}

function packageDocument(book: Book, now: Date): string {
  const id = createHash('sha256').update(JSON.stringify(book)).digest('hex').slice(0, 32);
  const ids = book.chapters.map((_, index) => `chapter-${String(index + 1)}`);
  const manifest = ids
    .map((item) => `<item id="${item}" href="${item}.xhtml" media-type="application/xhtml+xml"/>`)
    .join('');
  const spine = ids.map((item) => `<itemref idref="${item}"/>`).join('');
  const author = book.author ? `<dc:creator>${escapeXml(book.author)}</dc:creator>` : '';
  const progression = isRtlLanguage(book.language) ? ' page-progression-direction="rtl"' : '';
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    `<dc:identifier id="book-id">urn:claw:${id}</dc:identifier>` +
    `<dc:title>${escapeXml(book.title)}</dc:title>` +
    `<dc:language>${escapeXml(book.language)}</dc:language>${author}` +
    `<meta property="dcterms:modified">${now.toISOString().slice(0, 19)}Z</meta></metadata>` +
    '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" ' +
    `properties="nav"/>${manifest}</manifest><spine${progression}>${spine}</spine></package>\n`
  );
}

function navigation(book: Book): string {
  const items = book.chapters
    .map(
      (chapter, index) =>
        `<li><a href="chapter-${String(index + 1)}.xhtml">${escapeXml(chapter.title)}</a></li>`,
    )
    .join('');
  return page(book, book.title, `<nav epub:type="toc"><ol>${items}</ol></nav>`);
}

/** Reopens the book: the mimetype is first and stored, every part parses, the spine resolves. */
async function verifyEpub(bytes: Buffer, chapters: number, bounds: ZipBounds): Promise<void> {
  if (bytes.subarray(30, 58).toString('ascii') !== `mimetype${EPUB_MIMETYPE}`) {
    throw NicheError.verify('epubMimetype');
  }
  const zip = await openZip(bytes, bounds);
  const root = parseXml(await zip.text('OEBPS/content.opf'));
  const items = new Map(
    elementsNamed(root, 'item').map((item) => [item.getAttribute('id'), item.getAttribute('href')]),
  );
  const spine = elementsNamed(root, 'spine').flatMap((element) => childElements(element));
  if (spine.length !== chapters) {
    throw NicheError.verify('epubSpine');
  }
  for (const reference of spine) {
    const href = items.get(reference.getAttribute('idref'));
    if (!href || elementsNamed(parseXml(await zip.text(`OEBPS/${href}`)), 'body').length !== 1) {
      throw NicheError.verify('epubSpine');
    }
  }
}

export async function buildEpub(
  book: Book,
  maxChapters: number,
  bounds: ZipBounds,
  now: Date = new Date(),
): Promise<NicheBuild> {
  assertCount(book.chapters.length, maxChapters);
  const container =
    '<?xml version="1.0"?>\n<container version="1.0" ' +
    'xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile ' +
    'full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>' +
    '</rootfiles></container>';
  const bytes = await writeZip([
    { path: 'mimetype', content: EPUB_MIMETYPE, store: true },
    { path: 'META-INF/container.xml', content: container },
    { path: 'OEBPS/content.opf', content: packageDocument(book, now) },
    { path: 'OEBPS/nav.xhtml', content: navigation(book) },
    ...book.chapters.map((chapter, index) => chapterPart(book, chapter, index)),
  ]);
  await verifyEpub(bytes, book.chapters.length, bounds);
  return { bytes };
}

/** The first words of a text without a heading, as its title. */
function openingWords(text: string): string {
  const line = blockTitle(parseMarkdownDocument(text)[0]);
  return line.length > UNTITLED_MAX_CHARS
    ? `${line.slice(0, line.lastIndexOf(' ', UNTITLED_MAX_CHARS) + 1 || UNTITLED_MAX_CHARS).trimEnd()}…`
    : line;
}

/**
 * The headings chapters start at. One title and `##` headings under it is a book with chapters; more
 * than `maxChapters` of those, or several `#` headings, split at the highest level only.
 */
function chapterHeadings(source: string, maxChapters: number): ChapterHeading[] {
  const headings = bookParser()
    .parse(source, {})
    .flatMap((token, index, tokens) =>
      token.type === 'heading_open' && token.level === 0
        ? [
            {
              level: Number(token.tag.slice(1)),
              line: token.map?.[0] ?? 0,
              title: blockTitle(parseMarkdownDocument(`# ${tokens[index + 1]?.content ?? ''}`)[0]),
            },
          ]
        : [],
    );
  // A loop, not `Math.min(...levels)`: a text of 200,000 headings overflows the call stack.
  const top = headings.reduce((lowest, { level }) => Math.min(lowest, level), Infinity);
  const isTitled = headings.filter(({ level }) => level === top).length === 1;
  const under = headings.filter(({ level }) => level <= top + 1);
  return isTitled && under.length < maxChapters
    ? under
    : headings.filter(({ level }) => level === top);
}

/** A text or Markdown answer as a book. */
export function bookFromText(text: string, maxChapters: number): Book {
  const source = repairPipeTables(cleanText(text));
  const lines = source.split('\n');
  const headings = chapterHeadings(source, maxChapters);
  const starts = [{ line: 0, title: '' }, ...headings];
  const chapters = starts.flatMap(({ line, title }, index) => {
    const markdown = lines
      .slice(line, starts[index + 1]?.line)
      .join('\n')
      .trim();
    return markdown === '' ? [] : [{ title: title || openingWords(markdown) || '1', markdown }];
  });
  return {
    title: headings.find((heading) => heading.title !== '')?.title ?? chapters[0]?.title ?? '1',
    language: textLanguage(source),
    chapters,
  };
}
