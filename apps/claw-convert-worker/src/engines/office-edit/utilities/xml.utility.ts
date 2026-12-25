/* oxlint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import { FileErrorCode } from '@claw/shared-types';
import { type Document, DOMParser, type Element, XMLSerializer } from '@xmldom/xmldom';

import { XML_NAMESPACE } from '../constants/office-edit.constants';
import { EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { OfficePackage } from '../types/office-edit.types';

function corrupt(): OfficeEditError {
  return new OfficeEditError(FileErrorCode.SOURCE_CORRUPT, EditReason.UNREADABLE);
}

/** A warning is a tolerated habit of a real writer; anything worse refuses the file. */
function refuseErrors(level: string): void {
  if (level !== 'warning') {
    throw corrupt();
  }
}

/** XML 1.0 line endings only: U+0085, U+2028 and U+2029 are the user's own text and stay. */
function lineEndings(source: string): string {
  return source.replaceAll(/\r\n?/gu, '\n');
}

/** UTF-8 only, and no DOCTYPE at all: that is where entity bombs and external entities live. */
export function parseXml(bytes: Buffer): Document {
  const source = bytes.toString('utf8').replace(/^\uFEFF/u, '');
  if (source.includes('\u0000') || /<!DOCTYPE|<!ENTITY/iu.test(source)) {
    throw corrupt();
  }
  const parser = new DOMParser({ onError: refuseErrors, normalizeLineEndings: lineEndings });
  let document: Document;
  try {
    document = parser.parseFromString(source, 'application/xml');
  } catch {
    // The reader wraps whatever is thrown in its own error, so the refusal is raised here.
    throw corrupt();
  }
  if (!document.documentElement) {
    throw corrupt();
  }
  return document;
}

/** Every part that parsed has a root; this says so to the compiler, and refuses if it ever has none. */
export function rootOf(document: Document): Element {
  const root = document.documentElement;
  if (root === null) {
    throw corrupt();
  }
  return root;
}

export function readPart(pack: OfficePackage, name: string): Document {
  const bytes = pack.get(name);
  if (bytes === undefined) {
    throw corrupt();
  }
  return parseXml(bytes);
}

export function writePart(pack: OfficePackage, name: string, document: Document): void {
  pack.set(name, Buffer.from(new XMLSerializer().serializeToString(document), 'utf8'));
}

/** Every descendant with this local name, in document order, whatever its prefix. */
export function elements(root: Document | Element, localName: string): Element[] {
  return Array.from(root.getElementsByTagNameNS('*', localName));
}

export function children(parent: Element, localName: string): Element[] {
  return Array.from(parent.childNodes).filter(
    (node): node is Element => node.nodeType === 1 && (node as Element).localName === localName,
  );
}

/** A new element in the namespace and with the prefix of `like`. */
export function createLike(like: Element, localName: string): Element {
  const name = like.prefix ? `${like.prefix}:${localName}` : localName;
  const owner = like.ownerDocument;
  if (owner === null) {
    throw corrupt();
  }
  return owner.createElementNS(like.namespaceURI, name);
}

/** Word gives every paragraph and row an id of its own, which a copy must not repeat. */
export function dropIds(copy: Element): void {
  for (const node of [copy, ...elements(copy, '*')]) {
    for (const { name, localName } of Array.from(node.attributes)) {
      if (localName === 'paraId' || localName === 'textId') {
        node.removeAttribute(name);
      }
    }
  }
}

export function setText(node: Element, value: string): void {
  node.textContent = value;
  if (value !== value.trim()) {
    node.setAttributeNS(XML_NAMESPACE, 'xml:space', 'preserve');
  }
}
