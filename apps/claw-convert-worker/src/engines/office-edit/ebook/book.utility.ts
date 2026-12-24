import { FileErrorCode } from '@claw/shared-types';

import { EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { OfficePackage } from '../types/office-edit.types';
import { elements, readPart } from '../utilities/xml.utility';
import { BOOK_TITLE, PROPERTIES_PART, TITLE_LEVEL, WORD_PART } from './ebook.constants';
import type { Block, Book, Chapter, Reading } from './ebook.types';
import { blocksOf } from './word-blocks.utility';
import { escapeXml } from './word-inline.utility';
import { languageOf, linksOf, readWord } from './word-source.utility';

function property(pack: OfficePackage, name: string): string {
  const [node] = pack.has(PROPERTIES_PART) ? elements(readPart(pack, PROPERTIES_PART), name) : [];
  return escapeXml(node?.textContent?.trim() ?? '');
}

/** The highest heading level used more than once: a lone top heading is the title, not a chapter. */
function chapterLevel(blocks: readonly Block[]): number {
  const levels = blocks.flatMap(({ heading }) =>
    heading && heading.level !== TITLE_LEVEL ? [heading.level] : [],
  );
  const repeated = levels.filter((level, index) => levels.indexOf(level) !== index);
  return Math.min(...(repeated.length > 0 ? repeated : levels));
}

function chaptersOf(blocks: readonly Block[], fallback: string): Chapter[] {
  const level = chapterLevel(blocks);
  const groups: Block[][] = [];
  for (const block of blocks) {
    const current = groups.at(-1);
    const { heading } = block;
    const isStart = heading && heading.level !== TITLE_LEVEL && heading.level <= level;
    if (current && !isStart) {
      current.push(block);
    } else {
      groups.push([block]);
    }
  }
  return groups.map((group) => {
    const [first, ...sections] = group.flatMap(({ heading }) => (heading ? [heading] : []));
    const html = group.map((block) => block.html).join('\n');
    const footnotes = group.map((block) => block.footnotes ?? '').join('');
    return { title: first?.html ?? fallback, html: html + footnotes, sections };
  });
}

/** The book in a Word file. `name` is the user's name for the file. */
export function readBook(pack: OfficePackage, name = ''): Book {
  const source = readWord(pack);
  const { language, isRtl } = languageOf(source);
  const reading: Reading = {
    source,
    isRtl,
    links: linksOf(pack, WORD_PART),
    after: [],
    footnotes: [],
    noteNumbers: new Map(),
    noteLinks: new Map(),
    headingCount: 0,
    counters: new Map(),
    pictures: new Map(),
    hasLostPicture: false,
  };
  const [body] = elements(source.document, 'body');
  const blocks: Block[] = [];
  for (const block of body ? blocksOf(reading, body) : []) {
    blocks.push({ ...block, footnotes: reading.footnotes.splice(0).join('') });
  }
  if (blocks.length === 0) {
    throw new OfficeEditError(FileErrorCode.SOURCE_CORRUPT, EditReason.EMPTY);
  }
  const headings = blocks.flatMap(({ heading }) => (heading ? [heading] : []));
  const main = headings.find(({ level }) => level === TITLE_LEVEL) ?? headings[0];
  const named = escapeXml(name.replace(/\.docx$/iu, '').trim());
  const names = [property(pack, 'title'), main?.html, named];
  const title = names.find(Boolean) ?? BOOK_TITLE;
  return {
    title,
    author: property(pack, 'creator'),
    language,
    isRtl,
    chapters: chaptersOf(blocks, title),
    pictures: [...reading.pictures.values()],
    hasLostPicture: reading.hasLostPicture,
  };
}
