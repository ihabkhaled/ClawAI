/* oxlint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import type { Element } from '@xmldom/xmldom';

import { children, elements } from '../utilities/xml.utility';
import {
  EMU_PER_PIXEL,
  INLINE_WRAPPERS,
  PICTURE_TYPES,
  UNPRINTABLE,
  XML_ENTITIES,
} from './ebook.constants';
import type { Reading } from './ebook.types';
import { htmlOf } from './word-blocks.utility';
import { attribute, childValue, linksOf, toggle } from './word-source.utility';

export function escapeXml(text: string): string {
  return text
    .replaceAll(UNPRINTABLE, '')
    .replaceAll(/["&<>]/gu, (character) => XML_ENTITIES.get(character) ?? '');
}

export function childElements(node: Element): Element[] {
  return Array.from(node.childNodes).filter((child): child is Element => child.nodeType === 1);
}

function pictureOf(reading: Reading, id: string | undefined): string | null {
  const part = reading.links.parts.get(id ?? '') ?? '';
  const bytes = reading.source.pack.get(part);
  const known = reading.pictures.get(part);
  if (known || !bytes) {
    return known?.name ?? null;
  }
  const head = bytes.toString('latin1', 0, 16);
  const type = PICTURE_TYPES.find(({ magic }) => magic.test(head));
  if (!type) {
    return null;
  }
  const name = `images/image-${String(reading.pictures.size + 1)}.${type.extension}`;
  reading.pictures.set(part, { name, mime: type.mime, bytes });
  return name;
}

/** A picture, or its description when a book cannot show it. */
function pictureHtml(reading: Reading, holder: Element, id: string | undefined): string {
  const alt = escapeXml(attribute(elements(holder, 'docPr')[0], 'descr') ?? '');
  const name = pictureOf(reading, id);
  if (name === null) {
    reading.hasLostPicture = true;
    return alt && `<em>[${alt}]</em>`;
  }
  const width = Number(attribute(elements(holder, 'extent')[0], 'cx') ?? 0) / EMU_PER_PIXEL;
  const size = width >= 1 ? ` width="${String(Math.round(width))}"` : '';
  return `<img src="${name}" alt="${alt}"${size}/>`;
}

function graphicHtml(reading: Reading, holder: Element): string {
  const [box] = elements(holder, 'txbxContent');
  if (box) {
    reading.after.push(htmlOf(reading, box));
    return '';
  }
  const pictures = [
    ...elements(holder, 'blip').map((node) => attribute(node, 'embed')),
    ...elements(holder, 'imagedata').map((node) => attribute(node, 'id')),
  ];
  // A chart or diagram cannot be carried over; a plain shape or rule carries nothing to read.
  const isDrawnData = [...elements(holder, 'chart'), ...elements(holder, 'relIds')].length > 0;
  const wanted = pictures.length === 0 && isDrawnData ? [undefined] : pictures;
  return wanted.map((id) => pictureHtml(reading, holder, id)).join('');
}

function footnoteHtml(reading: Reading, node: Element): string {
  const kind = node.localName === 'endnoteReference' ? 'endnote' : 'footnote';
  const note = reading.source.notes.get(`${kind}:${attribute(node, 'id') ?? ''}`);
  if (!note) {
    return '';
  }
  // A note may point at notes, and at itself: written at every mark, a few of them fill a library.
  const known = reading.noteNumbers.get(note);
  if (known !== undefined) {
    return `<sup>${String(known)}</sup>`;
  }
  reading.noteNumbers.set(note, reading.noteNumbers.size + 1);
  const number = String(reading.noteNumbers.size);
  const { links } = reading;
  const noteLinks =
    reading.noteLinks.get(kind) ?? linksOf(reading.source.pack, `word/${kind}s.xml`);
  reading.noteLinks.set(kind, noteLinks);
  reading.links = noteLinks;
  const html = htmlOf(reading, note);
  reading.links = links;
  reading.footnotes.push(
    `<aside epub:type="footnote" id="n${number}"><p><a href="#r${number}">${number}</a></p>${html}</aside>`,
  );
  return `<a epub:type="noteref" id="r${number}" href="#n${number}"><sup>${number}</sup></a>`;
}

function runPieceHtml(reading: Reading, node: Element): string {
  switch (node.localName) {
    case 't':
      return escapeXml((node.textContent ?? '').replaceAll(/[\r\n]/gu, ' '));
    case 'tab':
      return ' ';
    case 'cr':
      return '<br/>';
    case 'br':
      return ['page', 'column'].includes(attribute(node, 'type') ?? '') ? '' : '<br/>';
    case 'noBreakHyphen':
      return '\u2011';
    case 'ruby':
      return children(node, 'rubyBase')
        .map((base) => inlineHtml(reading, base))
        .join('');
    case 'footnoteReference':
    case 'endnoteReference':
      return footnoteHtml(reading, node);
    case 'drawing':
    case 'pict':
    case 'object':
      return graphicHtml(reading, node);
    case 'AlternateContent': {
      const [choice] = [...children(node, 'Choice'), ...children(node, 'Fallback')];
      return choice ? piecesHtml(reading, choice) : '';
    }
    default:
      return '';
  }
}

function piecesHtml(reading: Reading, node: Element): string {
  return childElements(node)
    .map((piece) => runPieceHtml(reading, piece))
    .join('');
}

function runHtml(reading: Reading, node: Element): string {
  const [properties] = children(node, 'rPr');
  if (toggle(properties, 'vanish') === true) {
    return '';
  }
  const html = piecesHtml(reading, node);
  if (html.trim() === '') {
    return html;
  }
  const style = reading.source.styles.get(childValue(properties, 'rStyle') ?? '');
  const position = childValue(properties, 'vertAlign');
  const tags: [string, boolean | undefined][] = [
    ['strong', toggle(properties, 'b') ?? style?.bold],
    ['em', toggle(properties, 'i') ?? style?.italic],
    ['u', toggle(properties, 'u')],
    ['s', toggle(properties, 'strike')],
    ['sup', position === 'superscript'],
    ['sub', position === 'subscript'],
  ];
  return tags
    .filter(([, isOn]) => isOn)
    .reduce((inner, [tag]) => `<${tag}>${inner}</${tag}>`, html);
}

/** A formula as text: powers and indices stay raised and lowered, a fraction becomes (a)/(b). */
function mathHtml(node: Element): string {
  const part = (name: string): string => children(node, name).map(mathHtml).join('');
  switch (node.localName) {
    case 't':
      return escapeXml(node.textContent ?? '');
    case 'sSup':
    case 'sSub':
    case 'sSubSup': {
      const [low, high] = [part('sub'), part('sup')];
      return `${part('e')}${low && `<sub>${low}</sub>`}${high && `<sup>${high}</sup>`}`;
    }
    case 'f':
      return `(${part('num')})/(${part('den')})`;
    case 'rad': {
      const degree = part('deg');
      return `${degree && `<sup>${degree}</sup>`}√(${part('e')})`;
    }
    default:
      return childElements(node).map(mathHtml).join('');
  }
}

function linkHtml(reading: Reading, node: Element): string {
  const html = inlineHtml(reading, node);
  const url = reading.links.urls.get(attribute(node, 'id') ?? '');
  return url === undefined || html === '' ? html : `<a href="${escapeXml(url)}">${html}</a>`;
}

function inlinePieceHtml(reading: Reading, node: Element): string {
  if (INLINE_WRAPPERS.has(node.localName ?? '')) {
    return inlineHtml(reading, node);
  }
  switch (node.localName) {
    case 'r':
      return runHtml(reading, node);
    case 'hyperlink':
      return linkHtml(reading, node);
    case 'oMath':
    case 'oMathPara':
      return mathHtml(node);
    default:
      return '';
  }
}

/** The text, emphasis, links and pictures of a paragraph. */
export function inlineHtml(reading: Reading, node: Element): string {
  return childElements(node)
    .map((piece) => inlinePieceHtml(reading, piece))
    .join('');
}
