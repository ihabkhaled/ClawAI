import { randomUUID } from 'node:crypto';

import type { OfficePackage } from '../types/office-edit.types';
import { BOOK_STYLE, EPUB_CONTAINER, EPUB_MIME, MIMETYPE_PART, XML_HEAD } from './ebook.constants';
import type { Book, Chapter } from './ebook.types';

function fileOf(index: number): string {
  return `chapter-${String(index + 1)}.xhtml`;
}

function pageOf(book: Book, title: string, body: string): string {
  const direction = book.isRtl ? ' dir="rtl"' : '';
  return `${XML_HEAD}
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${book.language}" lang="${book.language}"${direction}>
<head><title>${title}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}
</body>
</html>`;
}

/** A chapter with the headings one level below it, which is what readers show without crowding. */
function contentsEntry({ title, sections }: Chapter, index: number): string {
  const top = Math.min(...sections.map(({ level }) => level));
  const inner = sections
    .filter(({ level }) => level === top)
    .map(({ id, html }) => `<li><a href="${fileOf(index)}#${id}">${html}</a></li>`)
    .join('');
  return `<li><a href="${fileOf(index)}">${title}</a>${inner && `<ol>${inner}</ol>`}</li>`;
}

function packageOf(book: Book): string {
  const { chapters, pictures, language } = book;
  const direction = book.isRtl ? ' page-progression-direction="rtl"' : '';
  const creator = book.author && `<dc:creator>${book.author}</dc:creator>`;
  const pages = chapters.map(
    (_, index) =>
      `<item id="c${String(index)}" href="${fileOf(index)}" media-type="application/xhtml+xml"/>`,
  );
  const images = pictures.map(
    ({ name, mime }, index) => `<item id="i${String(index)}" href="${name}" media-type="${mime}"/>`,
  );
  const order = chapters.map((_, index) => `<itemref idref="c${String(index)}"/>`);
  const modified = new Date().toISOString().replace(/\.\d+Z$/u, 'Z');
  return `${XML_HEAD}
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${language}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:${randomUUID()}</dc:identifier><dc:title>${book.title}</dc:title><dc:language>${language}</dc:language>${creator}<meta property="dcterms:modified">${modified}</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/>${pages.join('')}${images.join('')}</manifest>
<spine${direction}>${order.join('')}</spine>
</package>`;
}

/** The parts of an EPUB 3 book, its type mark first as the format demands. */
export function epubParts(book: Book): OfficePackage {
  const contents = `<nav epub:type="toc"><h1>${book.title}</h1><ol>${book.chapters.map(contentsEntry).join('')}</ol></nav>`;
  const texts: [string, string][] = [
    [MIMETYPE_PART, EPUB_MIME],
    ['META-INF/container.xml', EPUB_CONTAINER],
    ['OEBPS/content.opf', packageOf(book)],
    ['OEBPS/nav.xhtml', pageOf(book, book.title, contents)],
    ['OEBPS/style.css', BOOK_STYLE],
    ...book.chapters.map(({ title, html }, index): [string, string] => [
      `OEBPS/${fileOf(index)}`,
      pageOf(book, title, html),
    ]),
  ];
  return new Map([
    ...texts.map(([name, text]): [string, Buffer] => [name, Buffer.from(text, 'utf8')]),
    ...book.pictures.map(({ name, bytes }): [string, Buffer] => [`OEBPS/${name}`, bytes]),
  ]);
}
