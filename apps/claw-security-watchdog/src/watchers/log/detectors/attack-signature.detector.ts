import type { DetectorFinding, ParsedNginxAccessLine } from '../types';

/**
 * Known attack-signature substrings/patterns for SQL injection, XSS and
 * path-traversal payloads, checked against the request path, referer and
 * user-agent of an access-log line (both raw and percent-decoded, so an
 * encoded `..%2f` or `%3Cscript%3E` still matches).
 */
const SQLI_PATTERNS: RegExp[] = [
  /\bunion\b[\s\S]{0,40}\bselect\b/i,
  /\bor\b\s+['"]?1['"]?\s*=\s*['"]?1/i,
  /\bsleep\(\s*\d+\s*\)/i,
  /\bselect\b[\s\S]{0,40}\bfrom\b/i,
  /'\s*(or|and)\s*'?1'?\s*=\s*'?1/i,
  /;\s*drop\s+table/i,
  /\bbenchmark\(/i,
  /\bxp_cmdshell\b/i,
];

const XSS_PATTERNS: RegExp[] = [
  /<script\b/i,
  /javascript:/i,
  /on(error|load|mouseover)\s*=/i,
  /<img\b[^>]*onerror/i,
  /document\.cookie/i,
];

const PATH_TRAVERSAL_PATTERNS: RegExp[] = [
  /(\.\.\/){2,}/,
  /\.\.\\{2,}/,
  /\betc\/passwd\b/i,
  /\bwin\.ini\b/i,
  /\.\.%2f/i,
  /%2e%2e%2f/i,
  /%2e%2e\//i,
];

type AttackCategory = 'sqli' | 'xss' | 'path-traversal';

function decodeSafely(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function matchesCategory(target: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(target));
}

/**
 * Scans one access-log line for known attack signatures.
 *
 * - Exactly one category matched: 'suspicious'.
 * - Two or more distinct categories matched in the same request (e.g. a
 *   path-traversal attempt that also carries a SQLi payload): 'confirmed-threat'.
 */
export function detectAttackSignatures(line: ParsedNginxAccessLine): DetectorFinding | null {
  const rawTarget = `${line.path}\n${line.referer}\n${line.userAgent}`;
  const decodedTarget = decodeSafely(rawTarget);
  const target = `${rawTarget}\n${decodedTarget}`;

  const categories = new Set<AttackCategory>();
  if (matchesCategory(target, SQLI_PATTERNS)) categories.add('sqli');
  if (matchesCategory(target, XSS_PATTERNS)) categories.add('xss');
  if (matchesCategory(target, PATH_TRAVERSAL_PATTERNS)) categories.add('path-traversal');

  if (categories.size === 0) return null;

  const categoryList = [...categories];
  return {
    severity: categoryList.length >= 2 ? 'confirmed-threat' : 'suspicious',
    kind: 'attack-signature',
    source: line.remoteAddr,
    summary: `Attack signature(s) [${categoryList.join(', ')}] in request "${line.method} ${line.path}"`,
    evidence: {
      categories: categoryList,
      method: line.method,
      path: line.path,
      referer: line.referer,
      userAgent: line.userAgent,
    },
  };
}
