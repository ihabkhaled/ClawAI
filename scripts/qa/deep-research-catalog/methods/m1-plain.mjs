// M1: a plain request with the robots.txt verdict. Proves status, content type, size and real text length.
import { hasPreviewMetadata } from '../lib/classify.mjs';

export async function runM1(ctx, slot, url, found) {
  const page = await ctx.page(url);
  const { classified } = page;
  const read = classified.outcome === 'READ';
  ctx.addRow({
    method: 'M1',
    route: 'plain',
    kind: slot,
    slot,
    url,
    page,
    reads: read ? [slot] : [],
    cls: 'LIVE',
    evidence: classified.outcome === 'THIN' && hasPreviewMetadata(classified, page.result.body),
    found,
  });
  return page;
}
