import { describe, expect, it } from 'vitest';
import { detectAttackSignatures } from '../attack-signature.detector';
import { parseNginxAccessLine } from '../../parsers/nginx-access-log.parser';

function accessLine(
  path: string,
  userAgent = 'curl/8.0',
  referer = '-',
): ReturnType<typeof parseNginxAccessLine> {
  const line = `203.0.113.7 - - [05/Dec/2026:13:45:01 +0000] "GET ${path} HTTP/1.1" 200 1 "${referer}" "${userAgent}" crawler= verdict=none`;
  return parseNginxAccessLine(line);
}

describe('detectAttackSignatures', () => {
  it('returns null for a benign request', () => {
    const line = accessLine('/api/v1/health');
    expect(line).not.toBeNull();
    expect(detectAttackSignatures(line!)).toBeNull();
  });

  it('flags a single SQLi signature as suspicious', () => {
    const line = accessLine("/api/v1/threads?id=1' OR '1'='1");
    const finding = detectAttackSignatures(line!);
    expect(finding).not.toBeNull();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.kind).toBe('attack-signature');
    expect((finding?.evidence as { categories: string[] }).categories).toContain('sqli');
  });

  it('flags a single XSS signature as suspicious', () => {
    const line = accessLine('/api/v1/search?q=%3Cscript%3Ealert(1)%3C/script%3E');
    const finding = detectAttackSignatures(line!);
    expect(finding).not.toBeNull();
    expect(finding?.severity).toBe('suspicious');
    expect((finding?.evidence as { categories: string[] }).categories).toContain('xss');
  });

  it('flags a single path-traversal signature as suspicious', () => {
    const line = accessLine('/api/v1/files/download?path=..%2f..%2f..%2fetc%2fpasswd');
    const finding = detectAttackSignatures(line!);
    expect(finding).not.toBeNull();
    expect((finding?.evidence as { categories: string[] }).categories).toContain('path-traversal');
  });

  it('escalates to confirmed-threat when two distinct categories match the same request', () => {
    const line = accessLine("/api/v1/files/download?path=../../etc/passwd&q=' UNION SELECT 1,2,3");
    const finding = detectAttackSignatures(line!);
    expect(finding).not.toBeNull();
    expect(finding?.severity).toBe('confirmed-threat');
    const categories = (finding?.evidence as { categories: string[] }).categories;
    expect(categories.length).toBeGreaterThanOrEqual(2);
  });
});
