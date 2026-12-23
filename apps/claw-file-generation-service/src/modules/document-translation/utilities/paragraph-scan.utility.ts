import { XmlTokenKind } from '../enums/document-translation.enums';
import type {
  ElementRange,
  PropertiesBlock,
  ScanFrame,
  ScannedParagraph,
  ScanState,
  XmlBudget,
  XmlDialect,
  XmlToken,
} from '../types/document-translation.types';
import { decodeEntities, tokenizeXml } from './xml.utility';

function localName(dialect: XmlDialect, name: string): string {
  return dialect.localNames ? name.slice(name.indexOf(':') + 1) : name;
}

/** Run formatting with what does not change the look removed, so equal runs merge. */
function formatKey(raw: string): string {
  const key = raw
    .replaceAll(/<w:(?:lang|rtl|noProof)\b[^<>]*\/>/gu, '')
    .replaceAll(/ (?:lang|altLang|err|dirty|smtClean)="[^"]*"/gu, '');
  const bare = key.replaceAll(/\s/gu, '').replace(/\/>$|><\/(?:w|a):rPr>$|><\/rPr>$/u, '');
  return bare === '<w:rPr' || bare === '<a:rPr' || bare === '<rPr' ? '' : key;
}

/** Nothing on the two sides of a break reads as one piece. */
function breakAt(state: ScanState, name: string, paragraph: ScannedParagraph | null): void {
  const inProperties = state.stack.some((frame) => {
    const local = localName(state.dialect, frame.name);
    return local === state.dialect.runProps || local === state.dialect.paragraphProps;
  });
  if (paragraph && state.dialect.breakers.has(name) && !inProperties) {
    paragraph.lastKey = null;
  }
}

function closeElement(state: ScanState, frame: ScanFrame, range: ElementRange): void {
  const { dialect, stack, xml } = state;
  const parent = stack.at(-1);
  if (parent === undefined) {
    return;
  }
  parent.children.push(range);
  const block: PropertiesBlock = { ...range, openEnd: frame.openEnd, children: frame.children };
  const name = localName(dialect, frame.name);
  const parentName = localName(dialect, parent.name);
  if (name === dialect.runProps && parentName === dialect.run && parent.run) {
    parent.run.props = block;
    parent.run.key = formatKey(xml.slice(range.start, range.end));
  }
  if (name === dialect.paragraphProps && dialect.paragraphs.has(parentName) && parent.paragraph) {
    parent.paragraph.props = block;
  }
}

function openFrame(state: ScanState, token: XmlToken): ScanFrame {
  const { dialect, stack } = state;
  const parent = stack.at(-1);
  const name = localName(dialect, token.name);
  const frame: ScanFrame = {
    name: token.name,
    start: token.start,
    openEnd: token.end,
    paragraph: parent?.paragraph ?? null,
    run: parent?.run ?? null,
    children: [],
  };
  if (dialect.paragraphs.has(name)) {
    frame.paragraph = { openEnd: token.end, props: null, runs: [], groups: [], lastKey: null };
    frame.run = null;
    state.paragraphs.push(frame.paragraph);
  }
  if (name === dialect.run && frame.paragraph) {
    frame.run = { openEnd: token.end, key: '', props: null };
    frame.paragraph.runs.push(frame.run);
  }
  breakAt(state, name, frame.paragraph);
  return frame;
}

function addSlot(state: ScanState, frame: ScanFrame, closeStart: number): void {
  const { paragraph, run } = frame;
  if (!paragraph || state.skipDepth > 0) {
    return;
  }
  const slot = {
    openStart: frame.start,
    openEnd: frame.openEnd,
    closeStart,
    text: decodeEntities(state.xml.slice(frame.openEnd, closeStart)),
  };
  const key = run?.key ?? '';
  if (paragraph.lastKey === key) {
    paragraph.groups.at(-1)?.push(slot);
  } else {
    paragraph.groups.push([slot]);
    paragraph.lastKey = key;
  }
}

function step(state: ScanState, token: XmlToken): void {
  const { dialect, stack } = state;
  const name = localName(dialect, token.name);
  const range = { name: token.name, start: token.start, end: token.end, selfClosing: true };
  if (token.kind === XmlTokenKind.OPEN) {
    stack.push(openFrame(state, token));
    state.skipDepth += dialect.skip.has(name) ? 1 : 0;
    return;
  }
  if (token.kind === XmlTokenKind.EMPTY) {
    closeElement(state, openFrame(state, token), range);
    return;
  }
  const frame = stack.pop();
  if (!frame) {
    return;
  }
  state.skipDepth -= dialect.skip.has(name) ? 1 : 0;
  if (name === dialect.text) {
    addSlot(state, frame, token.start);
  }
  breakAt(state, name, frame.paragraph);
  closeElement(state, frame, { ...range, start: frame.start, selfClosing: false });
}

/** Every paragraph of one XML part with its formatted text groups. */
export function scanParagraphs(
  xml: string,
  dialect: XmlDialect,
  budget: XmlBudget,
): ScannedParagraph[] {
  const state: ScanState = { xml, dialect, stack: [], paragraphs: [], skipDepth: 0 };
  for (const token of tokenizeXml(xml, budget)) {
    if (token.kind !== XmlTokenKind.TEXT) {
      step(state, token);
    }
  }
  return state.paragraphs.filter((paragraph) => paragraph.groups.length > 0);
}

export function groupText(paragraph: ScannedParagraph): string[] {
  return paragraph.groups.map((group) => group.map((slot) => slot.text).join(''));
}
