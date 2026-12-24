import { parse as parseToml } from 'smol-toml';
import { parse as parseYaml } from 'yaml';

import { assertHolds, assertIntact, assertType } from '../utilities/facts.utility';
import { decodeText } from '../utilities/text.utility';
import { assertXml } from '../utilities/xml.utility';
import { overLimit } from '../verify-failure.error';
import type { StructureVerifier } from '../verify.types';

/** Any well-formed document with one root and no DOCTYPE. */
export const verifyXml: StructureVerifier = async (bytes, { limits }) => {
  if (bytes.length > limits.maxXmlPartBytes) {
    throw overLimit(limits.maxXmlPartBytes, bytes.length, 'bytes');
  }
  const xml = decodeText(bytes);
  assertType(/^\s*</u.test(xml));
  assertXml(xml);
  return { text: xml, hasVisual: false };
};

export const verifyYaml: StructureVerifier = async (bytes) => {
  const text = decodeText(bytes);
  const value: unknown = parseYaml(text);
  return { text, hasVisual: false, ...(Array.isArray(value) && { rows: value.length }) };
};

export const verifyToml: StructureVerifier = async (bytes) => {
  const text = decodeText(bytes);
  assertHolds(Object.keys(parseToml(text)).length > 0);
  return { text, hasVisual: false };
};

/** A string, a quoted name, a comment to the end of the line, a block comment, or one character. */
const SQL_TOKEN = /'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/|[^\s'"]|['"]/gu;

/** Every string and name is closed, brackets match, and the last statement is finished. Never run. */
export const verifySql: StructureVerifier = async (bytes) => {
  const text = decodeText(bytes);
  let depth = 0;
  let last = '';
  for (const [token] of text.matchAll(SQL_TOKEN)) {
    if (token.startsWith('--') || token.startsWith('/*')) {
      continue;
    }
    assertIntact(token !== "'" && token !== '"');
    depth += Number(token === '(') - Number(token === ')');
    assertIntact(depth >= 0 && (token !== ';' || depth === 0));
    last = token;
  }
  assertHolds(last !== '');
  assertIntact(last === ';');
  return { text, hasVisual: false };
};
