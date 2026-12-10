export type AttackCategory =
  | 'sqli'
  | 'xss'
  | 'path-traversal'
  | 'command-injection'
  | 'ssrf'
  | 'jndi'
  | 'template-injection'
  | 'php-wrapper'
  | 'nosql'
  | 'crlf'
  | 'prototype-pollution'
  | 'known-cve';

export type RequestPart = 'path' | 'query' | 'referer' | 'userAgent';

export interface SignatureMatch {
  category: AttackCategory;
  part: RequestPart;
  pattern: string;
  /** The pattern also fits ordinary text. Outside the path it never counts toward confirmed-threat. */
  weak: boolean;
}

export interface SignatureFamily {
  category: AttackCategory;
  /** Used in the summary line. */
  name: string;
  /** Which parts of the request this family is looked for in. */
  parts: readonly RequestPart[];
  patterns: readonly RegExp[];
  /** Strong like `patterns`, but only in the path: elsewhere they fit ordinary text. */
  pathPatterns?: readonly RegExp[];
  /** Strong like `patterns`, but not read inside a search box: developers type these. */
  outsideSearchPatterns?: readonly RegExp[];
  weakPatterns?: readonly RegExp[];
}

export interface ProbeFamily {
  id: string;
  name: string;
  /** Public CVE ids, only where the probe targets exactly that flaw. */
  cves: readonly string[];
}

export interface ProbeFamilyRule extends ProbeFamily {
  /** Matched against the normalised, lower-cased path and query. */
  pattern: RegExp;
}
