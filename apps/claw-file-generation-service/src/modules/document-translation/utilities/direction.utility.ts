import {
  AFTER_BIDI,
  AFTER_JC,
  AFTER_RTL,
  BEFORE_BIDI_VISUAL,
  CENTRED_LEVEL,
  CENTRED_PLACE,
  COMPLEX_LETTERS,
  COMPLEX_TWINS,
  DRAWING_FRAME,
  LETTERS,
  LINKS,
  RTL_LETTERS,
  TITLE_PLACE,
} from '../constants/document-translation.constants';
import { XmlTokenKind } from '../enums/document-translation.enums';
import type {
  DrawingFrame,
  ScannedParagraph,
  Toggle,
  XmlEdit,
} from '../types/document-translation.types';
import { readAttribute, tokenizeXml, withAttribute } from './xml.utility';

/** Which way a text reads: null when it is digits, signs or a link and says nothing. */
export function readsRtl(text: string): boolean | null {
  const words = text.replaceAll(LINKS, ' ');
  const letters = words.match(LETTERS)?.length ?? 0;
  return letters === 0 ? null : (words.match(RTL_LETTERS)?.length ?? 0) * 2 > letters;
}

export function isMostlyRtl(text: string): boolean {
  return readsRtl(text) ?? false;
}

/** Writes one child of a properties block, or removes it, keeping the order the schema demands. */
function setChild(xml: string, target: Toggle, element: string): XmlEdit[] {
  const { props, name } = target;
  const existing = props?.children.find((child) => child.name === name);
  if (existing) {
    return [{ start: existing.start, end: existing.end, value: element }];
  }
  if (element === '') {
    return [];
  }
  const wrapped = `<${target.wrapper}>${element}</${target.wrapper}>`;
  if (!props) {
    return [{ start: target.parentOpenEnd, end: target.parentOpenEnd, value: wrapped }];
  }
  if (props.selfClosing) {
    return [{ start: props.start, end: props.end, value: wrapped }];
  }
  const next = props.children.find((child) => target.after.has(child.name));
  const at = next?.start ?? xml.lastIndexOf('</', props.end - 1);
  return [{ start: at, end: at, value: element }];
}

function paragraphChild(
  { props, openEnd: parentOpenEnd }: ScannedParagraph,
  name: string,
  after: ReadonlySet<string>,
): Toggle {
  return { props, parentOpenEnd, wrapper: 'w:pPr', name, after };
}

/** DOCX: `w:bidi` on the paragraph and `w:rtl` on its runs. */
export function wordDirection(xml: string, paragraph: ScannedParagraph, rtl: boolean): XmlEdit[] {
  const bidi = paragraphChild(paragraph, 'w:bidi', AFTER_BIDI);
  const runs = paragraph.runs.flatMap((run) =>
    setChild(
      xml,
      {
        props: run.props,
        parentOpenEnd: run.openEnd,
        wrapper: 'w:rPr',
        name: 'w:rtl',
        after: AFTER_RTL,
      },
      rtl ? '<w:rtl/>' : '',
    ),
  );
  return [...setChild(xml, bidi, rtl ? '<w:bidi/>' : ''), ...runs];
}

/**
 * Word draws Arabic, Hebrew, Thai or Hindi letters with a second set of marks: bold needs `w:bCs`, a
 * size `w:szCs`. A run written for Latin letters may hold the first set only.
 */
export function complexMarks(xml: string, paragraph: ScannedParagraph, text: string): XmlEdit[] {
  if (!COMPLEX_LETTERS.test(text)) {
    return [];
  }
  return paragraph.runs.flatMap((run) => {
    const children = run.props?.children ?? [];
    return children.flatMap((child) => {
      const twin = COMPLEX_TWINS.get(child.name);
      if (twin === undefined || children.some((other) => other.name === twin)) {
        return [];
      }
      const value = xml.slice(child.start, child.end).replaceAll(child.name, twin);
      return [{ start: child.end, end: child.end, value }];
    });
  });
}

/**
 * A line of digits in a document that now reads from the right goes to that side. It keeps its own
 * direction, or "+20 100 123" would be shown as "123 100 20+".
 */
export function wordAlignment(xml: string, paragraph: ScannedParagraph, rtl: boolean): XmlEdit[] {
  if (!rtl) {
    return wordDirection(xml, paragraph, false);
  }
  const jc = paragraph.props?.children.find((child) => child.name === 'w:jc');
  const side = jc && readAttribute(xml.slice(jc.start, jc.end), 'w:val');
  return side === undefined || side === 'left' || side === 'start'
    ? setChild(xml, paragraphChild(paragraph, 'w:jc', AFTER_JC), '<w:jc w:val="right"/>')
    : [];
}

/** The first column of every table stands on the side the document reads from. */
export function tableDirection(xml: string, rtl: boolean): XmlEdit[] {
  const edits: XmlEdit[] = [];
  let isOpen = false;
  // Read once already, within the limit; the edits added little.
  for (const token of tokenizeXml(xml, { limit: Number.POSITIVE_INFINITY, used: 0 })) {
    const { kind, name, start, end } = token;
    if (name === 'a:tblPr' && kind !== XmlTokenKind.CLOSE) {
      const value = withAttribute(xml.slice(start, end), 'rtl', rtl ? '1' : '0');
      edits.push({ start, end, value });
    } else if (name === 'w:tblPr' && kind === XmlTokenKind.EMPTY) {
      edits.push({ start, end, value: rtl ? '<w:tblPr><w:bidiVisual/></w:tblPr>' : '<w:tblPr/>' });
    } else if (name === 'w:tblPr' && kind === XmlTokenKind.OPEN) {
      isOpen = true;
    } else if (isOpen && kind !== XmlTokenKind.TEXT && !BEFORE_BIDI_VISUAL.has(name)) {
      isOpen = false;
      const to = name === 'w:bidiVisual' ? end : start;
      edits.push({ start, end: to, value: rtl ? '<w:bidiVisual/>' : '' });
    }
  }
  return edits;
}

/**
 * The shapes and tables of a slide in reading order, and which have centred text by themselves: a side
 * written on such a paragraph would move a title out of the middle.
 */
export function drawingFrames(xml: string, centresTitles: boolean): DrawingFrame[] {
  const starts = [...xml.matchAll(DRAWING_FRAME)].map((match) => match.index);
  return starts.map((start, index) => {
    const frame = xml.slice(start, starts[index + 1]);
    const head = frame.slice(0, frame.search(/<a:p[ >]/u));
    const isCentred =
      CENTRED_PLACE.test(head) ||
      CENTRED_LEVEL.test(head) ||
      (centresTitles && TITLE_PLACE.test(head));
    return { start, isCentred };
  });
}

/** PPTX and drawing text: `rtl` and the side of `a:pPr`. For a line of digits only the side. */
export function drawingDirection(
  xml: string,
  paragraph: ScannedParagraph,
  { rtl, isCentred, isNeutral }: { rtl: boolean; isCentred: boolean; isNeutral: boolean },
): XmlEdit[] {
  const { props, openEnd } = paragraph;
  const tag = props === null ? '<a:pPr/>' : xml.slice(props.start, props.openEnd);
  const side = readAttribute(tag, 'algn');
  const mirrored = new Map([
    ['l', 'r'],
    ['r', 'l'],
  ]);
  const wanted = side === null ? (rtl && !isCentred ? 'r' : null) : (mirrored.get(side) ?? null);
  const aligned = wanted === null ? tag : withAttribute(tag, 'algn', wanted);
  const isPlain = isNeutral || (!rtl && props === null);
  const value = isPlain ? aligned : withAttribute(aligned, 'rtl', rtl ? '1' : '0');
  if (value === tag) {
    return [];
  }
  return props === null
    ? [{ start: openEnd, end: openEnd, value }]
    : [{ start: props.start, end: props.openEnd, value }];
}
