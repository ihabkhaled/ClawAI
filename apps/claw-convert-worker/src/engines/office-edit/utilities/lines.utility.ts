import type { Element } from '@xmldom/xmldom';

import { LINE_END } from '../constants/office-edit.constants';
import { children, createLike, setText } from './xml.utility';

function textLike(like: Element, value: string): Element {
  const text = createLike(like, 't');
  setText(text, value);
  return text;
}

/** In Word a line break and a tab are elements of the run, between its texts. */
function layInRun(text: Element, run: Element): void {
  const [first = '', ...rest] = (text.textContent ?? '').split(/(\r\n?|[\n\t])/u);
  const next = text.nextSibling;
  setText(text, first);
  for (const part of rest) {
    if (part === '\t') {
      run.insertBefore(createLike(text, 'tab'), next);
    } else if (LINE_END.test(part)) {
      run.insertBefore(createLike(text, 'br'), next);
    } else if (part !== '') {
      run.insertBefore(textLike(text, part), next);
    }
  }
}

/** On a slide a line break stands between two runs, in the look of the text around it. */
function layBetweenRuns(text: Element, run: Element): void {
  const [first = '', ...rest] = (text.textContent ?? '').split(LINE_END);
  const properties = children(run, 'rPr');
  const next = run.nextSibling;
  setText(text, first);
  for (const line of rest) {
    const lineBreak = createLike(run, 'br');
    const following = run.cloneNode(false) as Element;
    for (const node of properties) {
      lineBreak.appendChild(node.cloneNode(true));
      following.appendChild(node.cloneNode(true));
    }
    following.appendChild(textLike(text, line));
    run.parentNode?.insertBefore(lineBreak, next);
    run.parentNode?.insertBefore(following, next);
  }
}

/** Turns the new lines and tabs typed into a text node into what the format shows as such. */
export function layLines(text: Element): void {
  const run = text.parentNode as Element | null;
  if (run?.localName !== 'r') {
    return;
  }
  if (text.namespaceURI?.includes('wordprocessingml')) {
    layInRun(text, run);
  } else if (text.namespaceURI?.includes('drawingml')) {
    layBetweenRuns(text, run);
  }
}
