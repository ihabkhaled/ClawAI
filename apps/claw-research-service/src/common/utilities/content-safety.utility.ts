/**
 * Content safety utilities. Fetched and scraped page content lands in
 * the LLM prompt — this pass flags known prompt-injection patterns and
 * redacts secret-looking tokens before the bundle goes out.
 *
 * Philosophy for Session 1:
 *   - NEVER block a request. Always return content.
 *   - Redactions happen inline (replace token → "[REDACTED]").
 *   - Injection detection does NOT rewrite text — the caller decides.
 *     (Per plan: "log warning, redact, keep going.")
 *
 * Full defense-in-depth is tracked for Session 5 (heuristic scoring,
 * multi-pass sanitization, per-tenant override list).
 */

import { detectPromptInjection } from '@claw/shared-utilities';

import { REDACTION_REPLACEMENT, SECRET_PATTERNS } from '../constants/content-safety.constants';
import type {
  ContentSafetyResult,
  InjectionFilterResult,
  SecretRedactionResult,
} from '../types/content-safety.types';

export function filterPromptInjection(text: string): InjectionFilterResult {
  return { text, detected: detectPromptInjection(text) };
}

export function redactSecrets(text: string): SecretRedactionResult {
  let redactedCount = 0;
  let out = text;
  for (const { pattern } of SECRET_PATTERNS) {
    const matches = out.match(pattern);
    if (matches === null || matches.length === 0) {
      continue;
    }
    redactedCount += matches.length;
    out = out.replace(pattern, REDACTION_REPLACEMENT);
  }
  return { text: out, redactedCount };
}

export function sanitizeForLlm(text: string): ContentSafetyResult {
  const injection = filterPromptInjection(text);
  const redacted = redactSecrets(injection.text);
  return {
    text: redacted.text,
    detected: injection.detected,
    redactedCount: redacted.redactedCount,
  };
}
