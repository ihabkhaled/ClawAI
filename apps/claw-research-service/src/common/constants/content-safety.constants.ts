/**
 * Prompt-injection & secret-pattern regexes. Intentionally conservative;
 * better to miss an injection than to erase legitimate content. Full
 * defense-in-depth (scoring, multi-pass, ML) comes in Session 5.
 */

export const REDACTION_REPLACEMENT = '[REDACTED]';

/** What a model is sent in place of a page that instructs it. */
export const WITHHELD_PAGE_NOTICE =
  '[Text withheld: this page contains instructions addressed to an AI.]';

// Redaction patterns. Order matters — longer-match patterns first so
// narrower patterns don't swallow parts of bigger secrets.
export const SECRET_PATTERNS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  // Key=value style secrets (api_key=…, apikey=…, api-key=…, password=…, secret=…)
  { id: 'api-key-kv', pattern: /\bapi[_-]?key\s*=\s*[^\s'"<>,;]{4,}/gi },
  { id: 'password-kv', pattern: /\bpassword\s*=\s*[^\s'"<>,;]{3,}/gi },
  { id: 'secret-kv', pattern: /\bsecret\s*=\s*[^\s'"<>,;]{4,}/gi },
  // The `name: value` form; the value needs a digit, so ordinary prose about passwords stays.
  // Every repetition before the digit is bounded: this runs on hostile fetched pages.
  {
    id: 'named-secret-colon',
    pattern:
      /\b(?:api[_-]?key|password|secret)\s{0,3}:\s{0,3}(?=[^\s'"<>,;\d]{0,200}\d)[^\s'"<>,;]{6,}/gi,
  },
  { id: 'sk-key', pattern: /\bsk-[A-Za-z0-9_-]{16,}/g },
  { id: 'stripe-key', pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g },
  { id: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{30,}/g },
  { id: 'slack-token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  // Authorization headers
  { id: 'bearer', pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{10,}/gi },
  { id: 'basic', pattern: /\bBasic\s+[A-Za-z0-9+/=]{10,}/gi },
  // Cloud provider patterns
  { id: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'aws-secret-key', pattern: /\baws_secret_access_key\s*=\s*[^\s'"<>,;]{10,}/gi },
  // GitHub patterns
  { id: 'github-pat-classic', pattern: /\bghp_[A-Za-z0-9]{30,}\b/g },
  { id: 'github-pat-server', pattern: /\bghs_[A-Za-z0-9]{30,}\b/g },
  { id: 'github-pat-fine', pattern: /\bgithub_pat_[A-Za-z0-9_]{50,}\b/g },
  // Generic 40+ hex (sha-like / old-style API keys)
  { id: 'hex-40plus', pattern: /\b[a-f0-9]{40,}\b/gi },
];
