import { FileErrorCode } from '@claw/shared-types';
import {
  type Attr,
  type Document,
  DOMParser,
  type Element,
  type Node,
  XMLSerializer,
} from '@xmldom/xmldom';
import sharp from 'sharp';

import {
  DATA_IMAGE,
  ELEMENTS,
  PLAIN_DOCTYPE,
  SVG_MAX_ATTRIBUTES,
  SVG_MAX_DEPTH,
  SVG_NAMESPACE,
} from './image.constants';
import type { ImageContext } from './image.types';
import { decodeFailure, ImageFailure } from './image-failure';
import { ensureWithin } from './image-guard.utility';

function refused(): ImageFailure {
  return new ImageFailure(FileErrorCode.REFUSED_UNSAFE);
}
function corrupt(): ImageFailure {
  return new ImageFailure(FileErrorCode.SOURCE_CORRUPT);
}

/** xmldom's lists are array-like but not iterable. */
function listed<T>(list: { length: number; item: (index: number) => unknown }): T[] {
  return Array.from({ length: list.length }, (_, index) => list.item(index) as T);
}

function ensureNoOutsideUrl(value: string): void {
  const compact = value.replaceAll(/\s+/gu, '').toLowerCase();
  if (compact.includes('image-set(') || /url\((?!["']?#)/u.test(compact)) {
    throw refused();
  }
}

/** An unfinished comment stays, and is refused with the rest. */
function withoutComments(css: string): string {
  const open = css.indexOf('/*');
  const close = open === -1 ? -1 : css.indexOf('*/', open + 2);
  return close === -1 ? css : `${css.slice(0, open)} ${withoutComments(css.slice(close + 2))}`;
}

/** CSS may only point inside the document; escapes could hide a reference, so they are refused. */
function ensureSafeStyle(value: string): void {
  if (value.includes('\\') || value.includes('@') || value.replaceAll(/\s+/gu, '').includes('/*')) {
    throw refused();
  }
  ensureNoOutsideUrl(value);
}

async function ensureSafeImage(href: string, context: ImageContext): Promise<void> {
  const payload = DATA_IMAGE.exec(href)?.[1];
  if (payload === undefined) {
    throw refused();
  }
  const bytes = Buffer.from(payload, 'base64');
  // The bytes must be the raster they claim: an SVG inside would be parsed all over again.
  const start = bytes.subarray(0, 4).toString('hex');
  if (!['89504e47', 'ffd8ff', '47494638'].some((magic) => start.startsWith(magic))) {
    throw refused();
  }
  const meta = await sharp(bytes, { limitInputPixels: false })
    .metadata()
    .catch((error: unknown) => {
      throw decodeFailure(error);
    });
  ensureWithin('pixels', meta.width * meta.height, context.limits.maxPixels);
}

/** Attributes a browser or renderer reads as CSS and that may name a resource. */
function isPaint(name: string): boolean {
  return /^(?:style|fill|stroke|filter|clip-path|cursor|mask.*|marker.*|background.*)$/u.test(name);
}

/** An id, label or font name may hold any character; only what is read as CSS may not. */
function ensureSafeAttribute(name: string, value: string): void {
  const check = isPaint(name) ? ensureSafeStyle : ensureNoOutsideUrl;
  check(value);
}

/** Editor data in another namespace: never drawn, and it may hold a user's own paths and names. */
function isForeign(attribute: Attr): boolean {
  const xlink = 'http://www.w3.org/1999/xlink';
  if (attribute.prefix === 'xmlns') {
    return ![SVG_NAMESPACE, xlink].includes(attribute.value);
  }
  if (!attribute.prefix || attribute.prefix === 'xml') {
    return false;
  }
  const isLink = attribute.prefix === 'xlink' || attribute.namespaceURI === xlink;
  return !(isLink && attribute.localName === 'href');
}

/** Returns whether editor data was removed. */
async function inspectAttributes(element: Element, context: ImageContext): Promise<boolean> {
  let removed = false;
  for (const attribute of listed<Attr>(element.attributes)) {
    const name = (attribute.localName ?? attribute.name).toLowerCase();
    if (isForeign(attribute)) {
      element.removeAttributeNode(attribute);
      removed ||= attribute.prefix !== 'xmlns';
      continue;
    }
    if (name.startsWith('on') || name === 'base') {
      throw refused();
    }
    if (attribute.name === 'xmlns' || attribute.prefix === 'xmlns') {
      continue;
    }
    if (name !== 'href' && name !== 'src') {
      ensureSafeAttribute(name, attribute.value);
    } else if (!attribute.value.startsWith('#')) {
      if (element.localName !== 'image') {
        throw refused();
      }
      await ensureSafeImage(attribute.value, context);
    }
  }
  return removed;
}

function childElements(element: Element): Element[] {
  return listed<Node>(element.childNodes).filter((node): node is Element => node.nodeType === 1);
}

/** How many elements the renderer ends up drawing, counting every `<use>` copy. */
function ensureBounded(root: Element, byId: Map<string, Element>, max: number): void {
  const memo = new Map<Element, number>();
  const visit = (element: Element, depth: number): number => {
    ensureWithin('svgDepth', depth, SVG_MAX_DEPTH);
    const known = memo.get(element);
    if (known !== undefined) {
      return known;
    }
    let total = 1;
    // xmldom answers '' for a missing attribute; the link may use any prefix bound to XLink.
    const links = listed<Attr>(element.attributes).filter((item) => item.localName === 'href');
    const targets = links.flatMap((link) => {
      const target = element.localName === 'use' ? byId.get(link.value.slice(1)) : undefined;
      return target ? [target] : [];
    });
    for (const child of [...childElements(element), ...targets]) {
      total += visit(child, depth + 1);
      ensureWithin('svgElements', total, max);
    }
    memo.set(element, total);
    return total;
  };
  visit(root, 0);
}

/** Counted in the text, because reading them is the slow part: no `<` can stand inside a tag. */
function ensureFewAttributes(source: string): void {
  for (const piece of source.split('<')) {
    const count = piece.match(/=\s*["']/gu)?.length ?? 0;
    ensureWithin('svgAttributes', count, SVG_MAX_ATTRIBUTES);
  }
}

/** Stops at the first mistake, before a hostile file makes the reader list very many. */
function parse(source: string): Document {
  const fail = (): never => {
    throw corrupt();
  };
  try {
    return new DOMParser({
      // Every level, warnings too: a drawing the reader had to guess about is not drawn.
      onError: fail,
    }).parseFromString(source, 'image/svg+xml');
  } catch {
    throw corrupt();
  }
}

/**
 * Accepts a drawing that only points inside itself and returns it re-serialised. Anything that
 * could run code, load a file or an address, or expand without bound is refused, not stripped.
 * `cleaned` says editor data was left out.
 */
export async function safeSvg(
  bytes: Buffer,
  context: ImageContext,
): Promise<{ svg: string; cleaned: boolean }> {
  ensureWithin('svgBytes', bytes.length, context.settings.svgMaxBytes);
  const source = bytes
    .toString('utf8')
    .replace(/^\uFEFF/u, '')
    .replace(PLAIN_DOCTYPE, '');
  // No other DTD, no entity, no stylesheet or other processing instruction.
  if (/<!(?:DOCTYPE|ENTITY)/iu.test(source) || /<\?(?!xml\s)/u.test(source)) {
    throw refused();
  }
  ensureFewAttributes(source);
  const root = parse(source).documentElement;
  if (root?.localName !== 'svg' || (root.namespaceURI ?? SVG_NAMESPACE) !== SVG_NAMESPACE) {
    throw corrupt();
  }
  const elements = [root, ...listed<Element>(root.getElementsByTagName('*'))];
  ensureWithin('svgElements', elements.length, context.settings.svgMaxElements);
  const byId = new Map<string, Element>();
  let cleaned = false;
  for (const element of elements) {
    // Editor data in other namespaces is never drawn; it is dropped.
    if (element.namespaceURI && element.namespaceURI !== SVG_NAMESPACE) {
      element.parentNode?.removeChild(element);
      cleaned = true;
      continue;
    }
    if (!ELEMENTS.has(element.localName ?? '')) {
      throw refused();
    }
    cleaned = (await inspectAttributes(element, context)) || cleaned;
    if (element.localName === 'style') {
      // Taken out for good, so the renderer reads exactly the text that was checked.
      element.textContent = withoutComments(element.textContent ?? '');
      ensureSafeStyle(element.textContent);
    }
    const id = element.getAttribute('id');
    if (id) {
      byId.set(id, element);
    }
  }
  ensureBounded(root, byId, context.settings.svgMaxElements);
  if (!root.getAttribute('xmlns')) {
    root.setAttribute('xmlns', SVG_NAMESPACE);
  }
  return { svg: new XMLSerializer().serializeToString(root), cleaned };
}
