import type { EvidenceMatch, EvidenceRow } from './evidence.types';

const ORDER: Record<EvidenceMatch, number> = {
  'request-id': 0,
  'source-address': 1,
  'service-error': 2,
};

/** Best match first, then time; duplicates removed; cut at the row and byte caps. */
export function selectRows(
  candidates: readonly EvidenceRow[],
  maxRows: number,
  maxBytes: number,
): { rows: EvidenceRow[]; truncated: boolean } {
  const ordered = [...candidates].sort(
    (a, b) => ORDER[a.match] - ORDER[b.match] || Date.parse(a.time) - Date.parse(b.time),
  );
  const seen = new Set<string>();
  const rows: EvidenceRow[] = [];
  let bytes = 0;
  for (const row of ordered) {
    const { match: _match, ...line } = row;
    const key = JSON.stringify(line);
    if (seen.has(key)) continue;
    seen.add(key);
    bytes += Buffer.byteLength(JSON.stringify(row), 'utf8');
    if (rows.length >= maxRows || bytes > maxBytes) return { rows, truncated: true };
    rows.push(row);
  }
  return { rows, truncated: false };
}
