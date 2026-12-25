/* oxlint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import { FileErrorCode } from '@claw/shared-types';
import type { Document, Element } from '@xmldom/xmldom';

import { EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { OfficePackage } from '../types/office-edit.types';
import { relationshipsOf, relationshipsPartOf } from '../utilities/relationships.utility';
import { children, elements, readPart } from '../utilities/xml.utility';
import {
  LINK_MAX_CHARS,
  LINK_PATTERN,
  LIST_LEVELS,
  LIST_TYPES,
  RTL_SCRIPTS,
  SCRIPT_LANGUAGES,
  STYLES_PART,
  UNKNOWN_LANGUAGE,
  WORD_PART,
} from './ebook.constants';
import type { ListKind, PartLinks, WordSource, WordStyle } from './ebook.types';

/** An attribute by its local name, whatever its prefix. */
export function attribute(node: Element | undefined, localName: string): string | undefined {
  return Array.from(node?.attributes ?? []).find((it) => it.localName === localName)?.value;
}

export function childValue(node: Element | undefined, localName: string): string | undefined {
  return node && attribute(children(node, localName)[0], 'val');
}

/** A yes-or-no property: present without a value means yes. Undefined when it is not there. */
export function toggle(node: Element | undefined, localName: string): boolean | undefined {
  const [found] = node ? children(node, localName) : [];
  return found && !/^(?:0|false|off|none)$/u.test(attribute(found, 'val') ?? '1');
}

function optionalNumber(value: string | undefined): number | undefined {
  return value !== undefined && /^\d+$/u.test(value) ? Number(value) : undefined;
}

export function numberingOf(properties: Element | undefined): Pick<WordStyle, 'numId' | 'level'> {
  const [numbering] = properties ? children(properties, 'numPr') : [];
  return {
    numId: childValue(numbering, 'numId'),
    level: optionalNumber(childValue(numbering, 'ilvl')),
  };
}

function ownStyle(node: Element): WordStyle {
  const [paragraph] = children(node, 'pPr');
  const [run] = children(node, 'rPr');
  return {
    name: childValue(node, 'name') ?? '',
    outline: optionalNumber(childValue(paragraph, 'outlineLvl')),
    ...numberingOf(paragraph),
    bold: toggle(run, 'b'),
    italic: toggle(run, 'i'),
  };
}

/** Each style with what it takes over from the styles it is based on. Each is worked out once. */
function stylesOf(root: Document | null): Map<string, WordStyle> {
  const nodes = new Map(
    (root ? elements(root, 'style') : []).map((node) => [attribute(node, 'styleId') ?? '', node]),
  );
  const parentOf = (id: string): string => childValue(nodes.get(id), 'basedOn') ?? '';
  const styles = new Map<string, WordStyle>();
  for (const id of nodes.keys()) {
    const chain = new Set<string>();
    for (let at = id; nodes.has(at) && !styles.has(at) && !chain.has(at); at = parentOf(at)) {
      chain.add(at);
    }
    for (const next of [...chain].reverse()) {
      const node = nodes.get(next);
      if (node) {
        const own = ownStyle(node);
        const inherited = styles.get(parentOf(next));
        own.outline ??= inherited?.outline;
        own.numId ??= inherited?.numId;
        own.level ??= inherited?.level;
        own.bold ??= inherited?.bold;
        own.italic ??= inherited?.italic;
        styles.set(next, own);
      }
    }
  }
  return styles;
}

function levelsOf(abstract: Element): (readonly [string, ListKind])[] {
  return children(abstract, 'lvl')
    .slice(0, LIST_LEVELS)
    .map((level) => {
      const format = childValue(level, 'numFmt') ?? 'decimal';
      const kind = {
        tag: format === 'bullet' || format === 'none' ? ('ul' as const) : ('ol' as const),
        type: LIST_TYPES.get(format) ?? '',
        start: optionalNumber(childValue(level, 'start')) ?? 1,
      };
      return [attribute(level, 'ilvl') ?? '', kind] as const;
    });
}

function listsOf(root: Document | null): Map<string, ListKind> {
  const lists = new Map<string, ListKind>();
  if (root === null) {
    return lists;
  }
  const abstracts = new Map(
    elements(root, 'abstractNum').map((node) => [attribute(node, 'abstractNumId'), levelsOf(node)]),
  );
  for (const list of elements(root, 'num')) {
    for (const [level, kind] of abstracts.get(childValue(list, 'abstractNumId')) ?? []) {
      lists.set(`${attribute(list, 'numId') ?? ''}:${level}`, kind);
    }
  }
  return lists;
}

export function linksOf(pack: OfficePackage, part: string): PartLinks {
  const name = relationshipsPartOf(part);
  const all = pack.has(name) ? elements(readPart(pack, name), 'Relationship') : [];
  const urls = all
    .filter((node) => node.getAttribute('TargetMode') === 'External')
    .map((node): [string, string] => [
      node.getAttribute('Id') ?? '',
      node.getAttribute('Target') ?? '',
    ]);
  return {
    parts: new Map(relationshipsOf(pack, part).map((it) => [it.id, it.part])),
    urls: new Map(urls.filter(([, url]) => url.length <= LINK_MAX_CHARS && LINK_PATTERN.test(url))),
  };
}

/** Only text and pictures are read, so macros, signatures and outside links do not matter here. */
export function readWord(pack: OfficePackage): WordSource {
  if (!pack.has(WORD_PART)) {
    throw new OfficeEditError(FileErrorCode.SOURCE_CORRUPT, EditReason.UNREADABLE);
  }
  const optional = (name: string): Document | null =>
    pack.has(name) ? readPart(pack, name) : null;
  const notes = ['footnote', 'endnote'].flatMap((kind) => {
    const root = optional(`word/${kind}s.xml`);
    return (root ? elements(root, kind) : []).map((node): [string, Element] => [
      `${kind}:${attribute(node, 'id') ?? ''}`,
      node,
    ]);
  });
  return {
    pack,
    document: readPart(pack, WORD_PART),
    styles: stylesOf(optional(STYLES_PART)),
    lists: listsOf(optional('word/numbering.xml')),
    notes: new Map(notes),
  };
}

function scriptOf(language: string): string {
  try {
    return new Intl.Locale(language).maximize().script ?? '';
  } catch {
    return '';
  }
}

/** The language of most letters. Word names one for every script, used or not, so the text decides. */
export function languageOf({ pack, document }: WordSource): { language: string; isRtl: boolean } {
  const text = elements(document, 't')
    .map((node) => node.textContent ?? '')
    .join(' ');
  const [kana, ...others] = SCRIPT_LANGUAGES.map((it) => ({
    ...it,
    count: text.match(it.letters)?.length ?? 0,
  }));
  const most = Math.max(...others.map(({ count }) => count));
  // Japanese is mostly written with Chinese characters, so any kana decides.
  const main = kana?.count ? kana : others.find(({ count }) => count === most && count > 0);
  const styles = pack.has(STYLES_PART) ? [readPart(pack, STYLES_PART)] : [];
  const declared = [document, ...styles]
    .flatMap((root) => elements(root, 'lang'))
    .flatMap((node) => ['val', 'bidi', 'eastAsia'].map((name) => attribute(node, name) ?? ''))
    .find((language) => main?.scripts.includes(scriptOf(language)));
  return {
    language: declared ?? main?.language ?? UNKNOWN_LANGUAGE,
    isRtl: main?.scripts.some((script) => RTL_SCRIPTS.has(script)) === true,
  };
}
