/**
 * Driver, network and runtime text that research runs stored before research-service wrote fixed
 * sentences. Matched narrowly: a warning may quote the user's own words.
 */
export const RESEARCH_RAW_WARNING_PATTERNS: readonly RegExp[] = [
  /`prisma\.|Database error\. Code|invalid byte sequence for encoding/u,
  /\bis not a function\b|\bis not iterable\b|Cannot read propert/u,
  /Unexpected token|Unexpected end of JSON|\bBusiness Exception\b|\b(?:Type|Reference|Syntax)Error\b/u,
  /\bE(?:CONNREFUSED|CONNRESET|NOTFOUND|AI_AGAIN|TIMEDOUT|HOSTUNREACH|NETUNREACH)\b/u,
  /getaddrinfo|socket hang up|: fetch failed\b/u,
];

export const RESEARCH_GENERIC_WARNING_KEY = 'research.evidence.warningGeneric';
