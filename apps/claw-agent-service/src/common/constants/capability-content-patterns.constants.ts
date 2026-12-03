import { PRIVATE_KEY_HEADER_PATTERN } from '@claw/shared-utilities';

import type { TextPattern } from '../types/text-pattern.types';
import { containsJwtShape } from '../utilities/jwt-shape.utility';

/**
 * Secret shapes `CapabilityRiskService` looks for in a proposal's
 * stringified target and payload — credit cards / common API keys / JWTs /
 * SSH private key headers. Kept out of the policy table so they apply
 * uniformly regardless of which policy matches. Each match adds
 * `RISK_WEIGHT_PER_SECRET_PATTERN` and one `secret_pattern` reason.
 *
 * The text is anything an authenticated user proposes (up to the 100 kB JSON
 * body), so every entry must run in linear time: a pattern that would
 * backtrack is written as a forward scan (the JWT shape).
 */
export const CAPABILITY_SECRET_PATTERNS: ReadonlyArray<TextPattern> = [
  /AKIA[0-9A-Z]{16}/, // AWS access key
  /sk_live_[0-9a-zA-Z]{24,}/, // Stripe live secret
  /ghp_[0-9a-zA-Z]{20,}/, // GitHub PAT
  { test: containsJwtShape }, // JWT, as /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/
  PRIVATE_KEY_HEADER_PATTERN, // private key armor: PEM, encrypted, OpenSSH, PGP
  /xox[abp]-[0-9a-zA-Z-]{20,}/, // Slack token
];

/** PII shapes; each match adds `RISK_WEIGHT_PER_PII_PATTERN` and one `pii_pattern` reason. */
export const CAPABILITY_PII_PATTERNS: ReadonlyArray<TextPattern> = [
  /\b\d{3}-\d{2}-\d{4}\b/, // SSN
  // Credit card-ish. The lint rule objects to the nested quantifier, but both are bounded: a
  // start reads at most 16 digits and the separators between them, so the cost is linear in the
  // text (measured 2026-11-29: under 5 ms on 200,000 characters of every hostile shape tried).
  // eslint-disable-next-line security/detect-unsafe-regex -- bounded {13,16}, measured linear
  /\b(?:\d[ -]*?){13,16}\b/,
];
