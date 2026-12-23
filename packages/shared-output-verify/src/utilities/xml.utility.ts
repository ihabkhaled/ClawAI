import { XMLParser, XMLValidator } from 'fast-xml-parser';

import { VerifyCheck } from '../verify-check.enum';
import { failed, overLimit } from '../verify-failure.error';
import type { VerifyLimits } from '../verify.types';
import { decodeEntities } from './text.utility';
import { yieldTurn } from './turn.utility';
import type { ZipEntry } from './zip-reader.utility';

export type Parts = ReadonlyMap<string, string>;

export type XmlElement = { name: string; attributes: ReadonlyMap<string, string> };

const ATTRIBUTES = ':@';
const TEXT_NODE = '#text';

/** Well-formed, with no DOCTYPE (so no entity tricks). The bare HTML5 one is allowed where asked. */
export function assertXml(xml: string, allowHtmlDoctype = false): void {
  const checked = allowHtmlDoctype ? xml.replace(/<!DOCTYPE html\s*>/iu, '') : xml;
  if (/<!DOCTYPE/iu.test(checked) || XMLValidator.validate(checked) !== true) {
    throw failed(VerifyCheck.CORRUPT);
  }
}

/** Every XML part of a package. One turn each. */
export async function xmlParts(
  entries: readonly ZipEntry[],
  limits: VerifyLimits,
  signal: AbortSignal,
  extensions: readonly string[] = ['.xml', '.rels'],
): Promise<Parts> {
  const parts = new Map<string, string>();
  for (const { name, data } of entries) {
    if (!extensions.some((extension) => name.endsWith(extension))) {
      continue;
    }
    if (data.length > limits.maxXmlPartBytes) {
      throw overLimit(limits.maxXmlPartBytes, data.length, 'bytes');
    }
    await yieldTurn(signal);
    const xml = data.toString('utf-8').replace(/^\uFEFF/u, '');
    assertXml(xml, name.endsWith('.xhtml'));
    parts.set(name, xml);
  }
  return parts;
}

function isNode(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Every element in document order, namespace prefixes dropped. Call `assertXml` first. */
export function xmlElements(xml: string): XmlElement[] {
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '',
    removeNSPrefix: true,
    parseTagValue: false,
    parseAttributeValue: false,
    processEntities: false,
  });
  const found: XmlElement[] = [];
  const stack: unknown[] = [parser.parse(xml)];
  while (stack.length > 0) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      stack.push(...node.toReversed());
    } else if (isNode(node)) {
      const entry = Object.entries(node).find(([key]) => key !== ATTRIBUTES);
      if (entry !== undefined && entry[0] !== TEXT_NODE && !entry[0].startsWith('?')) {
        // eslint-disable-next-line security/detect-object-injection -- a fixed key of the parser
        const attributes = Object.entries(node[ATTRIBUTES] ?? {}).map(
          ([name, value]) => [name, decodeEntities(String(value))] as const,
        );
        found.push({ name: entry[0], attributes: new Map(attributes) });
        stack.push(entry[1]);
      }
    }
  }
  return found;
}
