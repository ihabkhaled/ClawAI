import { decodeText, visibleHtmlText } from '../utilities/text.utility';
import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';
import type { StructureVerifier } from '../verify.types';

/** TXT and Markdown: real text. */
export const verifyText: StructureVerifier = async (bytes) => ({
  text: decodeText(bytes),
  hasVisual: false,
});

/** A page with tags that are closed, and something to see. */
export const verifyHtml: StructureVerifier = async (bytes) => {
  const html = decodeText(bytes);
  const lower = html.toLowerCase();
  if (!/<(?:!doctype|[a-z])/u.test(lower)) {
    throw failed(VerifyCheck.TYPE_MISMATCH);
  }
  for (const tag of ['html', 'body']) {
    const opened = lower.includes(`<${tag}>`) || lower.includes(`<${tag} `);
    if (opened && !lower.includes(`</${tag}>`)) {
      throw failed(VerifyCheck.CORRUPT);
    }
  }
  return {
    text: visibleHtmlText(html),
    hasVisual: /<(?:img|svg|canvas|script)[\s/>]/iu.test(html),
  };
};
