import { assertHolds, assertType } from '../utilities/facts.utility';
import { decodeText, visibleHtmlText } from '../utilities/text.utility';
import { assertXml, xmlElements } from '../utilities/xml.utility';
import { VerifyCheck } from '../verify-check.enum';
import { failed, overLimit } from '../verify-failure.error';
import type { StructureVerifier } from '../verify.types';

const DRAWN: ReadonlySet<string> = new Set([
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'image',
  'use',
]);
/** Elements that run code or bring in another document. */
const ACTIVE: ReadonlySet<string> = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'handler',
  'listener',
]);
/** Styling that reaches outside the file, or hides what it says behind a CSS escape. */
const OUTSIDE_STYLE = /url\(["']?[^"'#]|@import|\\[\da-f]/u;
const LINKS: ReadonlySet<string> = new Set(['href', 'src']);

/** A drawing runs nothing and points only inside itself or at a picture it carries. */
function isActive(name: string, value: string): boolean {
  const key = name.toLowerCase();
  const target = value.replaceAll(/[\s\p{Cc}]/gu, '').toLowerCase();
  return LINKS.has(key)
    ? !target.startsWith('#') && !/^data:image\/(?:png|jpeg|gif|webp);/u.test(target)
    : key.startsWith('on') || target.includes('javascript:') || OUTSIDE_STYLE.test(target);
}

export const verifySvg: StructureVerifier = async (bytes, { limits }) => {
  if (bytes.length > limits.maxXmlPartBytes) {
    throw overLimit(limits.maxXmlPartBytes, bytes.length, 'bytes');
  }
  const svg = decodeText(bytes);
  assertType(/<svg[\s>]/u.test(svg));
  assertXml(svg);
  const elements = xmlElements(svg);
  assertType(elements[0]?.name === 'svg');
  const isUnsafe = elements.some(
    ({ name, attributes }) =>
      ACTIVE.has(name.toLowerCase()) ||
      [...attributes].some(([attribute, value]) => isActive(attribute, value)),
  );
  const styles = svg.split(/<style\b/iu).slice(1);
  const isStyled = styles.some((part) => isActive('style', part.split('</').at(0) ?? ''));
  if (isUnsafe || isStyled || /<\?(?!xml\s)/iu.test(svg)) {
    throw failed(VerifyCheck.CORRUPT, { reason: 'active_content' });
  }
  assertHolds(elements.some(({ name }) => DRAWN.has(name)));
  return { text: visibleHtmlText(svg), hasVisual: true };
};
