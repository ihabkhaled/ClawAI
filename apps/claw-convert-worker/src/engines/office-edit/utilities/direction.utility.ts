/* oxlint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import type { Element } from '@xmldom/xmldom';

import {
  AFTER_BIDI,
  AFTER_RTL,
  COMPLEX_LOOKS,
  RIGHT_TO_LEFT_LETTER,
} from '../constants/office-edit.constants';
import { children, createLike } from './xml.utility';

/**
 * The direction new text asks for, when it is not that of the text it follows: null leaves the paragraph
 * alone. A name in the other script, or text without letters, is no reason to turn a paragraph.
 */
function newDirection(before: string, after: string): 'rtl' | 'ltr' | null {
  const [first = ''] = /\p{L}/u.exec(after) ?? [];
  const wasRightToLeft = RIGHT_TO_LEFT_LETTER.test(before);
  if (RIGHT_TO_LEFT_LETTER.test(first) && !wasRightToLeft) {
    return 'rtl';
  }
  return first !== '' && wasRightToLeft && !RIGHT_TO_LEFT_LETTER.test(after) ? 'ltr' : null;
}

/** The properties element of a paragraph or run, which comes first in it. */
function propertiesOf(parent: Element, localName: string): Element {
  const found = children(parent, localName)[0];
  if (found !== undefined) {
    return found;
  }
  const made = createLike(parent, localName);
  parent.insertBefore(made, parent.firstChild);
  return made;
}

/** Says yes or no in a list of Word properties, ahead of those the format wants after it. */
function setFlag(
  properties: Element,
  localName: string,
  isOn: boolean,
  after: ReadonlySet<string>,
): void {
  for (const old of children(properties, localName)) {
    properties.removeChild(old);
  }
  const flag = createLike(properties, localName);
  if (!isOn) {
    // Said aloud, because the style of the paragraph may say the opposite.
    flag.setAttributeNS(properties.namespaceURI, `${properties.prefix ?? 'w'}:val`, '0');
  }
  let next = properties.firstChild;
  while (next !== null && !after.has((next as Element).localName ?? '')) {
    next = next.nextSibling;
  }
  properties.insertBefore(flag, next);
}

/** Word takes bold, italics and size of right-to-left letters from settings of their own. */
function copyLookForComplexScript(properties: Element): void {
  for (const [name, complexName] of COMPLEX_LOOKS) {
    const look = children(properties, name)[0];
    if (look === undefined || children(properties, complexName).length > 0) {
      continue;
    }
    const copy = createLike(properties, complexName);
    for (const item of Array.from(look.attributes)) {
      copy.setAttributeNS(item.namespaceURI, item.name, item.value);
    }
    properties.insertBefore(copy, look.nextSibling);
  }
}

function turnInWord(paragraph: Element, runs: readonly Element[], isRightToLeft: boolean): void {
  setFlag(propertiesOf(paragraph, 'pPr'), 'bidi', isRightToLeft, AFTER_BIDI);
  for (const run of runs) {
    const properties = propertiesOf(run, 'rPr');
    setFlag(properties, 'rtl', isRightToLeft, AFTER_RTL);
    if (isRightToLeft) {
      copyLookForComplexScript(properties);
    }
  }
}

function turnOnSlide(paragraph: Element, isRightToLeft: boolean): void {
  const properties = propertiesOf(paragraph, 'pPr');
  const [from, to] = isRightToLeft ? ['l', 'r'] : ['r', 'l'];
  // Centred stays centred; an edge that is not said comes from the layout.
  if (properties.getAttribute('algn') === from) {
    properties.setAttribute('algn', to);
  }
  properties.setAttribute('rtl', isRightToLeft ? '1' : '0');
}

/**
 * A paragraph whose text went from English to Arabic, or back, turns with it: read in the wrong direction,
 * its full stop, brackets and numbers stand in the wrong places.
 */
export function followDirection(
  paragraph: Element,
  runs: readonly Element[],
  before: string,
  after: string,
): void {
  const direction = newDirection(before, after);
  if (direction === null) {
    return;
  }
  if (paragraph.namespaceURI?.includes('wordprocessingml')) {
    turnInWord(paragraph, runs, direction === 'rtl');
  } else {
    turnOnSlide(paragraph, direction === 'rtl');
  }
}
