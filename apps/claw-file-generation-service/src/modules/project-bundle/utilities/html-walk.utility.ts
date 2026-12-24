import { type DefaultTreeAdapterTypes, parse } from 'parse5';

import type { HtmlElement } from '../types/project.types';

/** Every element of a page, walked with a stack so deep nesting cannot overflow. */
export function htmlElements(content: string): HtmlElement[] {
  const elements: HtmlElement[] = [];
  const stack: DefaultTreeAdapterTypes.Node[] = [parse(content)];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if ('tagName' in node) {
      elements.push({
        tag: node.tagName,
        attrs: new Map(node.attrs.map((attr) => [attr.name, attr.value])),
      });
    }
    if ('content' in node) {
      stack.push(node.content);
    }
    if ('childNodes' in node) {
      for (const child of node.childNodes) {
        stack.push(child);
      }
    }
  }
  return elements;
}
