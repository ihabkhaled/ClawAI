import {
  SAML_CLOSING_TAG_START,
  SAML_TAG_END,
  SAML_TAG_START,
  SAML_XML_ATTRIBUTE_PATTERN,
  SAML_XML_DECLARATION_END,
  SAML_XML_DECLARATION_START,
  SAML_XML_MAX_DEPTH,
  SAML_XML_MAX_ELEMENTS,
  SAML_XML_NAME_PATTERN,
} from '../constants/saml.constants';
import type { StrictXmlElement, StrictXmlState } from '../types/saml.types';

/**
 * A strict, forward-only reader of the XML a signature is checked over. It is
 * not a general parser: it answers `null` for anything it cannot read in exactly
 * one way. There are no comments, CDATA sections, DOCTYPEs or processing
 * instructions (only the leading XML declaration), every element is closed and
 * nested properly, attribute values use double quotes and hold no `<` or `>`,
 * no attribute repeats, and there is one root element with nothing around it.
 *
 * So the first `>` after a `<` always ends that tag, and what the verifier reads
 * from an element is what the signed bytes say. Linear on any input.
 */
export function readStrictXml(xml: string): StrictXmlElement[] | null {
  let at = declarationEnd(xml);
  if (at === -1) return null;
  const state: StrictXmlState = { elements: [], open: [] };
  for (;;) {
    const tagStart = xml.indexOf(SAML_TAG_START, at);
    const textEnd = tagStart === -1 ? xml.length : tagStart;
    // Text is allowed inside an element only.
    if (state.open.length === 0 && xml.slice(at, textEnd).trim() !== '') return null;
    if (tagStart === -1) break;
    const tagEnd = xml.indexOf(SAML_TAG_END, tagStart + 1);
    if (tagEnd === -1 || !readTag(xml, tagStart, tagEnd, state)) return null;
    at = tagEnd + 1;
  }
  return state.open.length === 0 && state.elements.length > 0 ? state.elements : null;
}

/** Where the document starts after its optional XML declaration, or -1. */
function declarationEnd(xml: string): number {
  if (!xml.startsWith(SAML_XML_DECLARATION_START)) return 0;
  const end = xml.indexOf(SAML_XML_DECLARATION_END);
  return end === -1 ? -1 : end + SAML_XML_DECLARATION_END.length;
}

function readTag(xml: string, start: number, end: number, state: StrictXmlState): boolean {
  return xml.startsWith(SAML_CLOSING_TAG_START, start)
    ? closeElement(xml, start, end, state)
    : openElement(xml, start, end, state);
}

function closeElement(xml: string, start: number, end: number, state: StrictXmlState): boolean {
  const element = state.open.pop();
  if (element?.name !== xml.slice(start + SAML_CLOSING_TAG_START.length, end).trimEnd()) {
    return false;
  }
  element.closeStart = start;
  element.end = end + 1;
  return true;
}

function openElement(xml: string, start: number, end: number, state: StrictXmlState): boolean {
  const selfClosing = xml.charAt(end - 1) === '/';
  const content = xml.slice(start + 1, selfClosing ? end - 1 : end);
  SAML_XML_NAME_PATTERN.lastIndex = 0;
  const name = SAML_XML_NAME_PATTERN.exec(content)?.[0];
  if (name === undefined) return false;
  const attributes = readAttributes(content, name.length);
  const parent = state.open.at(-1) ?? null;
  const secondRoot = parent === null && state.elements.length > 0;
  if (attributes === null || secondRoot) return false;
  if (state.elements.length >= SAML_XML_MAX_ELEMENTS) return false;
  if (state.open.length >= SAML_XML_MAX_DEPTH) return false;
  const element: StrictXmlElement = {
    name,
    localName: name.slice(name.indexOf(':') + 1),
    attributes,
    parent,
    children: [],
    start,
    openEnd: end + 1,
    closeStart: end + 1,
    end: end + 1,
  };
  parent?.children.push(element);
  state.elements.push(element);
  if (!selfClosing) state.open.push(element);
  return true;
}

/** The attributes of a tag from `from` on, or null when anything else is there. */
function readAttributes(content: string, from: number): Map<string, string> | null {
  const attributes = new Map<string, string>();
  let at = from;
  for (;;) {
    SAML_XML_ATTRIBUTE_PATTERN.lastIndex = at;
    const match = SAML_XML_ATTRIBUTE_PATTERN.exec(content);
    if (match === null) return content.slice(at).trim() === '' ? attributes : null;
    const [whole, name = '', value = ''] = match;
    if (attributes.has(name)) return null;
    attributes.set(name, value);
    at += whole.length;
  }
}
