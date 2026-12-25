/* eslint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import { DOMParser, type Element, type Node } from '@xmldom/xmldom';

import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import { cleanText } from './text.utility';

export function escapeXml(value: string): string {
  return cleanText(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Parses one XML part; any error, any entity declaration and any DOCTYPE with rules of its own
 * refuses the whole file. A plain DOCTYPE, as XHTML carries, is allowed.
 */
export function parseXml(source: string): Element {
  if (source.includes('<!ENTITY')) {
    throw NicheError.corrupt(NicheReason.INVALID_FILE);
  }
  let root: Element | null;
  try {
    const parser = new DOMParser({
      onError: (level) => {
        if (level !== 'warning') {
          throw NicheError.corrupt(NicheReason.INVALID_FILE);
        }
      },
    });
    const document = parser.parseFromString(source, 'application/xml');
    root = document.doctype?.internalSubset ? null : document.documentElement;
  } catch {
    throw NicheError.corrupt(NicheReason.INVALID_FILE);
  }
  if (!root) {
    throw NicheError.corrupt(NicheReason.INVALID_FILE);
  }
  return root;
}

export function childElements(node: Node): Element[] {
  return Array.from(node.childNodes).filter((child): child is Element => child.nodeType === 1);
}

/** Every element with this local name, in document order. */
export function elementsNamed(root: Element, name: string): Element[] {
  return Array.from(root.getElementsByTagName('*')).filter((element) => element.localName === name);
}
