import { HTML_PAGE_POLICY } from '../constants/document-render.constants';
import { escapeHtml } from '../utilities/html-escape.utility';
import type { FileRenderLimits } from '../types/file-render.types';
import { parseCompleteDocument } from '../utilities/content-completeness.utility';
import { renderDirectedHtml } from '../utilities/directed-html.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { documentMeta } from '../utilities/markdown-document.utility';

/**
 * Markdown to a standalone web page. Raw HTML in the answer is escaped
 * (markdown-it `html: false`), and `javascript:` links are refused by
 * markdown-it's link validation. A picture is shown as its text and the page carries a policy that
 * lets it load nothing from another address. The title and direction come from the answer
 * (F3, ADR-107): the page used to be "Generated Document", left to right,
 * whatever it held.
 */
export const convertToHtml = (
  content: string,
  title: string | null = null,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Buffer => {
  const meta = documentMeta(parseCompleteDocument(content, limits), title);
  const htmlBody = renderDirectedHtml(content);
  const langAttribute = meta.language === null ? '' : ` lang="${meta.language}"`;
  const fullHtml = `<!DOCTYPE html>
<html${langAttribute} dir="${meta.rtl ? 'rtl' : 'ltr'}">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${HTML_PAGE_POLICY}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(meta.title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 800px; margin: 0 auto; padding: 2rem; line-height: 1.6; color: #333; overflow-wrap: break-word; }
    h1, h2, h3 { margin-top: 1.5em; }
    code { background: #f4f4f4; padding: 0.2em 0.4em; border-radius: 3px; font-size: 0.9em; }
    pre { direction: ltr; text-align: left; background: #f4f4f4; padding: 1em; border-radius: 6px; overflow-x: auto; }
    .table { overflow-x: auto; }
    table { border-collapse: collapse; width: 100%; margin: 1em 0; }
    th, td { border: 1px solid #ddd; padding: 0.5em 1em; text-align: start; text-align: -webkit-match-parent; text-align: match-parent; }
    th { background: #f8f8f8; }
    blockquote { border-inline-start: 4px solid #ddd; margin: 1em 0; padding: 0.5em 1em; color: #666; }
    @media print { .table { overflow: visible; } table { font-size: 0.8em; } th, td { padding: 0.3em 0.4em; overflow-wrap: anywhere; } pre { white-space: pre-wrap; } }
  </style>
</head>
<body>
${htmlBody}
</body>
</html>`;
  return Buffer.from(fullHtml, 'utf-8');
};
