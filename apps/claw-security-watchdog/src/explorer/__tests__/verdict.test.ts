import { describe, expect, it } from 'vitest';
import { classifyVerdict, effectiveKind, type VerdictInput } from '../classify-verdict';
import { buildVerdictExpression } from '../verdict-expression';
import { VERDICT_KINDS, type Verdict } from '../verdict.constants';

type Doc = Record<string, unknown>;

function field(doc: Doc, path: string): unknown {
  return path
    .slice(1)
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        typeof value === 'object' && value !== null ? (value as Doc)[key] : undefined,
      doc,
    );
}

/** A tiny evaluator of the operators the verdict expression uses. */
function evaluate(expr: unknown, doc: Doc): unknown {
  if (typeof expr === 'string') return expr.startsWith('$') ? field(doc, expr) : expr;
  if (Array.isArray(expr)) return expr.map((item) => evaluate(item, doc));
  if (typeof expr !== 'object' || expr === null) return expr;
  const [operator, args] = Object.entries(expr as Doc)[0] ?? [];
  const list = (): unknown[] => (args as unknown[]).map((item) => evaluate(item, doc));
  switch (operator) {
    case '$ifNull': {
      const [value, fallback] = list();
      return value ?? fallback;
    }
    case '$cond': {
      const [test, yes, no] = args as unknown[];
      return evaluate(test, doc) ? evaluate(yes, doc) : evaluate(no, doc);
    }
    case '$type':
      return typeof evaluate(args, doc);
    case '$eq': {
      const [a, b] = list();
      return a === b;
    }
    case '$gt': {
      const [a, b] = list();
      return (a as number) > (b as number);
    }
    case '$and':
      return list().every(Boolean);
    case '$or':
      return list().some(Boolean);
    case '$split': {
      const [text, separator] = list();
      return (text as string).split(separator as string);
    }
    case '$setIntersection': {
      const [a, b] = list() as unknown[][];
      return (a ?? []).filter((item) => (b ?? []).includes(item));
    }
    case '$size':
      return (evaluate(args, doc) as unknown[]).length;
    case '$regexMatch': {
      const { input, regex } = args as { input: unknown; regex: string };
      // eslint-disable-next-line security/detect-non-literal-regexp -- patterns from the constants.
      return new RegExp(regex).test(String(evaluate(input, doc)));
    }
    case '$switch': {
      const { branches, default: fallback } = args as {
        branches: { case: unknown; then: unknown }[];
        default: unknown;
      };
      const hit = branches.find((branch) => evaluate(branch.case, doc));
      return hit === undefined ? fallback : hit.then;
    }
    default:
      throw new Error(`unsupported operator ${String(operator)}`);
  }
}

const event = (overrides: Partial<VerdictInput> & { kind?: unknown }): VerdictInput => {
  const { kind, ...rest } = overrides;
  return {
    domain: 'log',
    source: '203.0.113.9',
    severity: 'suspicious',
    summary: 'something',
    rawEvidence: kind === undefined ? {} : { kind },
    ...rest,
  };
};

const CASES: [string, VerdictInput, Verdict][] = [
  ['probe succeeded', event({ kind: 'probe-succeeded' }), 'incident'],
  ['credential attack succeeded', event({ kind: 'credential-attack-succeeded' }), 'incident'],
  ['unknown container', event({ kind: 'unknown-container' }), 'incident'],
  ['new superuser', event({ kind: 'new-superuser' }), 'incident'],
  ['sudoers', event({ kind: 'auth-sudoers-edit' }), 'incident'],
  ['cron', event({ kind: 'auth-cron-edit' }), 'incident'],
  ['log tamper', event({ kind: 'log-tamper-log-truncation' }), 'incident'],
  ['unmapped confirmed', event({ kind: 'brand-new', severity: 'confirmed-threat' }), 'incident'],
  ['attack signature', event({ kind: 'attack-signature', severity: 'confirmed-threat' }), 'attack'],
  ['joined kinds', event({ kind: 'attack-signature+unexpected-admin-access' }), 'attack'],
  ['joined takes gravest', event({ kind: 'attack-signature+probe-succeeded' }), 'incident'],
  ['path sweep', event({ kind: 'path-sweep' }), 'attack'],
  ['method anomaly', event({ kind: 'method-anomaly' }), 'attack'],
  ['slow scan', event({ kind: 'slow-scan' }), 'attack'],
  ['large response', event({ kind: 'large-response-after-attack' }), 'attack'],
  ['success after attack', event({ kind: 'success-after-attack' }), 'incident'],
  ['self probe', event({ kind: 'self-probe', severity: 'info' }), 'activity'],
  ['info ban', event({ kind: 'fail2ban-ban', severity: 'info' }), 'attack'],
  ['ban spike', event({ kind: 'fail2ban-ban-spike', severity: 'confirmed-threat' }), 'attack'],
  ['unban', event({ kind: 'fail2ban-unban', severity: 'info' }), 'activity'],
  ['info', event({ kind: 'host-reboot-required', severity: 'info' }), 'activity'],
  ['unmapped suspicious', event({ kind: 'brand-new' }), 'attack'],
  ['sensitive mount', event({ kind: 'sensitive-mount' }), 'posture'],
  ['drift', event({ kind: 'config-drift-confirmed', severity: 'confirmed-threat' }), 'posture'],
  ['cert expired', event({ kind: 'tls-cert-expired', severity: 'confirmed-threat' }), 'posture'],
  ['cert missing', event({ kind: 'tls-cert-missing' }), 'operational'],
  ['crash loop', event({ kind: 'crash-loop' }), 'operational'],
  ['unreadable cert', event({ kind: 'tls-cert-unreadable' }), 'operational'],
  [
    'correlated advisory',
    event({ kind: 'new-vulnerability', severity: 'confirmed-threat' }),
    'posture',
  ],
  ['pg auth failures', event({ kind: 'repeated-auth-failure' }), 'attack'],
  ['su to root', event({ kind: 'auth-su-root' }), 'posture'],
  [
    'silenced watchers',
    event({
      kind: 'watchers-silenced',
      source: 'watchdog-self-protection',
      severity: 'confirmed-threat',
    }),
    'operational',
  ],
  ['mcp detectorKind', event({ rawEvidence: { detectorKind: 'tool-call-spike' } }), 'operational'],
  [
    'old connection spike row',
    event({ summary: 'Connection count spike on "claw_auth": 90 active connections' }),
    'operational',
  ],
  [
    'old silencing row',
    event({
      source: 'watchdog-self-protection',
      severity: 'confirmed-threat',
      summary: 'Watcher(s) stopped emitting heartbeats, possible silencing: log',
    }),
    'operational',
  ],
  [
    'broken chain',
    event({
      source: 'watchdog-self-protection',
      severity: 'confirmed-threat',
      summary: "Watchdog's own tamper-evident log chain is broken: gap",
    }),
    'incident',
  ],
  [
    'vulnerability',
    event({ domain: 'vuln', severity: 'confirmed-threat', summary: 'x has an advisory' }),
    'posture',
  ],
  ['new redis user', event({ summary: 'A new Redis ACL user "x" appeared.' }), 'incident'],
  ['injection', event({ summary: 'Injection-shaped query pattern detected on "a"' }), 'attack'],
  [
    'quoted text later in a summary changes nothing',
    event({
      severity: 'confirmed-threat',
      summary: 'ssh login by "Connection count spike possible silencing"',
    }),
    'incident',
  ],
  [
    'summary is ignored when a kind exists',
    event({ kind: 'brand-new', summary: 'Connection count spike on x' }),
    'attack',
  ],
  ['non-string kind', event({ kind: { $ne: 1 }, severity: 'info' }), 'activity'],
];

describe('classifyVerdict and its Mongo mirror', () => {
  it.each(CASES)('%s', (_name, input, expected) => {
    expect(classifyVerdict(input)).toBe(expected);
    expect(evaluate(buildVerdictExpression(), { ...input })).toBe(expected);
  });

  it.each([
    ['incident', 'log-chain-broken internal-path-leak new-acl-user acl-user-escalated'],
    ['incident', 'auth-new-user auth-cron-edit auth-ssh-new-source log-tamper-log-gap'],
    ['attack', 'fail2ban-ban-burst connection-probing denied-call-burst suspicious-mcp-server'],
    ['attack', 'suspicious-tool-argument unexpected-connection-source auth-sudo-failure-burst'],
    ['posture', 'internet-exposed no-authentication auth-disabled config-drift new-vulnerability'],
    ['posture', 'config-drift-confirmed tls-cert-unparseable tls-cert-expired auth-su-root'],
    ['posture', 'tls-cert-expiring-soon auth-sudo-root-shell'],
    ['operational', 'tool-call-spike monitoring-gap log-input-lost tls-cert-unreadable'],
    ['operational', 'host-disk-high host-memory-high host-load-high host-failed-units'],
    ['activity', 'fail2ban-unban-burst mcp-server-registered host-reboot-required'],
    ['activity', 'host-security-updates'],
  ] as [Verdict, string][])('maps by kind alone to %s: %s', (verdict, kinds) => {
    for (const kind of kinds.split(' ')) {
      // a severity that would decide otherwise if the kind were not mapped
      const severity = verdict === 'activity' ? 'suspicious' : 'info';
      expect([kind, classifyVerdict(event({ kind, severity }))]).toEqual([kind, verdict]);
    }
  });

  it('puts every kind in exactly one list', () => {
    const all = VERDICT_KINDS.flatMap((entry) => entry.kinds);
    expect(new Set(all).size).toBe(all.length);
  });

  it('reads kind before detectorKind and survives missing evidence', () => {
    expect(effectiveKind({ kind: 'a', detectorKind: 'b' })).toBe('a');
    expect(effectiveKind(null)).toBe('');
    expect(classifyVerdict({ severity: 'info' })).toBe('activity');
  });
});
