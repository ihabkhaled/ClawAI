import type { McpActivityEvent, McpDetectorFinding } from '../types.js';

/**
 * Flags a `tool-invocation` whose arguments contain a string shaped like path traversal, a
 * command-injection payload, or a credential. This is pattern matching on shape, not a guarantee
 * of maliciousness - a legitimate tool can legitimately take a path - so every match is reported
 * at 'suspicious', never 'confirmed-threat', and the caller decides what to do.
 */

const PATH_TRAVERSAL_RE =
  /(\.\.[/\\]){1,}|%2e%2e(%2f|%5c)|\/etc\/passwd|\/etc\/shadow|[A-Za-z]:\\+windows\\+system32/i;

const COMMAND_INJECTION_RE =
  /(;|&&|\|\||`|\$\()\s*(rm\s+-rf|curl|wget|nc|ncat|bash|\/bin\/sh|\/bin\/bash|powershell|cmd(\.exe)?)\b|>\s*\/dev\/(tcp|udp)\//i;

const CREDENTIAL_SHAPED_RE =
  /AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;

type ArgumentMatchKind = 'path-traversal' | 'command-injection' | 'credential-shaped';

interface ArgumentMatch {
  path: string;
  kind: ArgumentMatchKind;
  /** The matched pattern only, never the full value (a credential match must not leak the secret). */
  matchedPattern: string;
}

const MAX_SCAN_DEPTH = 6;
const MAX_SCAN_KEYS = 200;

/** Walks a value tree (objects/arrays only go `MAX_SCAN_DEPTH` deep) and tests every string leaf. */
function scanValue(
  value: unknown,
  path: string,
  depth: number,
  budget: { keys: number },
  out: ArgumentMatch[],
): void {
  if (budget.keys <= 0 || depth > MAX_SCAN_DEPTH) return;
  if (typeof value === 'string') {
    budget.keys -= 1;
    if (PATH_TRAVERSAL_RE.test(value)) {
      out.push({
        path,
        kind: 'path-traversal',
        matchedPattern: PATH_TRAVERSAL_RE.exec(value)?.[0] ?? '',
      });
    }
    if (COMMAND_INJECTION_RE.test(value)) {
      out.push({
        path,
        kind: 'command-injection',
        matchedPattern: COMMAND_INJECTION_RE.exec(value)?.[0] ?? '',
      });
    }
    const credentialMatch = CREDENTIAL_SHAPED_RE.exec(value);
    if (credentialMatch) {
      out.push({
        path,
        kind: 'credential-shaped',
        matchedPattern: `${credentialMatch[0].slice(0, 6)}***`,
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length && budget.keys > 0; index += 1) {
      // `index` is this loop's own bounded counter (0..value.length), never a request-derived key.
      // eslint-disable-next-line security/detect-object-injection
      scanValue(value[index], `${path}[${index}]`, depth + 1, budget, out);
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (budget.keys <= 0) break;
      scanValue(child, path === '' ? key : `${path}.${key}`, depth + 1, budget, out);
    }
  }
}

export function detectSuspiciousArguments(events: McpActivityEvent[]): McpDetectorFinding[] {
  const findings: McpDetectorFinding[] = [];
  for (const event of events) {
    if (event.kind !== 'tool-invocation') continue;
    const matches: ArgumentMatch[] = [];
    scanValue(event.args, '', 0, { keys: MAX_SCAN_KEYS }, matches);
    if (matches.length === 0) continue;

    const kinds = Array.from(new Set(matches.map((match) => match.kind)));
    findings.push({
      severity: 'suspicious',
      kind: 'suspicious-tool-argument',
      source: event.targetId,
      summary: `tool '${event.toolName}' invoked with ${kinds.join(', ')}-shaped argument(s)`,
      evidence: {
        callId: event.callId,
        userId: event.userId,
        toolName: event.toolName,
        riskLevel: event.riskLevel,
        matches: matches.map((match) => ({
          path: match.path,
          kind: match.kind,
          matchedPattern: match.matchedPattern,
        })),
      },
    });
  }
  return findings;
}
