/* eslint-disable security/detect-non-literal-regexp -- test evaluator for fixed regexes */
import { describe, expect, it } from 'vitest';
import {
  classifyEventSeverity,
  classifyHeartbeatSeverity,
  type ClassifiableEvent,
} from '../classify-severity';
import { buildSeverityClassExpression } from '../severity-expression';
import { TAMPER_SOURCE } from '../severity.constants';

const event = (
  severity: string,
  kind?: string,
  extra: Record<string, unknown> = {},
  source = '10.0.0.1',
): ClassifiableEvent => ({
  source,
  severity,
  rawEvidence: kind === undefined ? extra : { kind, ...extra },
});

const CASES: { name: string; input: ClassifiableEvent; expected: string }[] = [
  ...[
    'probe-succeeded',
    'credential-attack-succeeded',
    'attack-signature+unexpected-admin-access',
  ].map((kind) => ({
    name: `confirmed ${kind}`,
    input: event('confirmed-threat', kind),
    expected: 'critical',
  })),
  {
    name: 'tamper source',
    input: event('suspicious', 'x', {}, TAMPER_SOURCE),
    expected: 'critical',
  },
  {
    name: 'confirmed attack signature',
    input: event('confirmed-threat', 'attack-signature'),
    expected: 'critical',
  },
  {
    name: 'confirmed auth compromise',
    input: event('confirmed-threat', 'auth-failure-burst-then-success'),
    expected: 'critical',
  },
  { name: 'confirmed other', input: event('confirmed-threat', 'traffic-spike'), expected: 'high' },
  { name: 'confirmed no kind', input: event('confirmed-threat'), expected: 'high' },
  { name: 'cert expired', input: event('suspicious', 'tls-cert-expired'), expected: 'high' },
  { name: 'crash loop', input: event('suspicious', 'crash-loop'), expected: 'high' },
  { name: 'disk 96', input: event('info', 'disk-usage', { usedPercent: 96 }), expected: 'high' },
  { name: 'disk 95', input: event('info', 'disk-usage', { usedPercent: 95 }), expected: 'high' },
  { name: 'disk 85', input: event('info', 'disk-usage', { usedPercent: 85 }), expected: 'medium' },
  {
    name: 'disk 50',
    input: event('suspicious', 'disk-usage', { usedPercent: 50 }),
    expected: 'low',
  },
  {
    name: 'disk no number',
    input: event('suspicious', 'disk-usage', { usedPercent: '99' }),
    expected: 'low',
  },
  {
    name: 'recidive ban',
    input: event('info', 'fail2ban-ban', { jail: 'Recidive' }),
    expected: 'medium',
  },
  {
    name: 'ordinary ban',
    input: event('info', 'fail2ban-ban', { jail: 'claw-nginx-scan' }),
    expected: 'low',
  },
  {
    name: 'ssh root login',
    input: event('confirmed-threat', 'auth-compromise-ssh-root'),
    expected: 'critical',
  },
  {
    name: 'sudoers edit',
    input: event('confirmed-threat', 'auth-sudoers-edit'),
    expected: 'critical',
  },
  {
    name: 'new ssh source',
    input: event('suspicious', 'auth-ssh-new-source'),
    expected: 'medium',
  },
  {
    name: 'ssh ban after many failures',
    input: event('suspicious', 'fail2ban-ban', { jail: 'sshd', failures: 12 }),
    expected: 'medium',
  },
  {
    name: 'ban after few failures',
    input: event('info', 'fail2ban-ban', { jail: 'sshd', failures: 4 }),
    expected: 'low',
  },
  {
    name: 'host event high level',
    input: event('suspicious', 'host-disk-high', { level: 'high' }),
    expected: 'high',
  },
  {
    name: 'host event medium level',
    input: event('suspicious', 'host-failed-units', { level: 'medium' }),
    expected: 'medium',
  },
  {
    name: 'host event low level',
    input: event('info', 'host-security-updates', { level: 'low' }),
    expected: 'low',
  },
  {
    name: 'unban in recidive',
    input: event('info', 'fail2ban-unban', { jail: 'recidive' }),
    expected: 'low',
  },
  { name: 'log input lost', input: event('suspicious', 'log-input-lost'), expected: 'medium' },
  { name: 'suspicious generic', input: event('suspicious', 'os-auth'), expected: 'medium' },
  {
    name: 'served attack',
    input: event('confirmed-threat', 'attack-served', { outcome: 'served' }),
    expected: 'critical',
  },
  ...['refused-at-edge', 'rate-limited', 'refused', 'not-found', 'redirected'].map((outcome) => ({
    name: `attack that was ${outcome}`,
    input: event('suspicious', 'attack-signature', { outcome }),
    expected: 'low',
  })),
  ...['served', 'server-error', 'unknown'].map((outcome) => ({
    name: `attack whose outcome is ${outcome}`,
    input: event('suspicious', 'attack-signature', { outcome }),
    expected: 'medium',
  })),
  {
    name: 'old attack event with no outcome',
    input: event('suspicious', 'attack-signature'),
    expected: 'medium',
  },
  {
    name: 'a refused outcome does not soften another kind',
    input: event('suspicious', 'unexpected-admin-access', { outcome: 'refused' }),
    expected: 'medium',
  },
  { name: 'suspicious no kind', input: event('suspicious'), expected: 'medium' },
  { name: 'single weak line', input: event('suspicious', 'nginx-access'), expected: 'low' },
  { name: 'quiet gap', input: event('suspicious', 'monitoring-gap'), expected: 'low' },
  { name: 'info', input: event('info', 'config-drift'), expected: 'low' },
  { name: 'path sweep', input: event('suspicious', 'path-sweep'), expected: 'low' },
  { name: 'slow scan', input: event('suspicious', 'slow-scan'), expected: 'low' },
  {
    name: 'refused method anomaly',
    input: event('suspicious', 'method-anomaly', { outcome: 'refused' }),
    expected: 'low',
  },
  {
    name: 'served method anomaly',
    input: event('suspicious', 'method-anomaly', { outcome: 'served' }),
    expected: 'medium',
  },
  {
    name: 'method anomaly with an unknown outcome',
    input: event('suspicious', 'method-anomaly', { outcome: 'unknown' }),
    expected: 'medium',
  },
  {
    name: 'success after attack',
    input: event('confirmed-threat', 'success-after-attack', { outcome: 'served' }),
    expected: 'critical',
  },
  {
    name: 'large response after attack',
    input: event('suspicious', 'large-response-after-attack', { outcome: 'served' }),
    expected: 'medium',
  },
  { name: 'self probe', input: event('info', 'self-probe'), expected: 'low' },
];

describe('classifyEventSeverity', () => {
  it.each(CASES)('$name -> $expected', ({ input, expected }) => {
    expect(classifyEventSeverity(input)).toBe(expected);
  });

  it('survives a missing evidence object', () => {
    expect(classifyEventSeverity({ source: 'a', severity: 'info', rawEvidence: null })).toBe('low');
    expect(classifyEventSeverity({ source: 'a', severity: 'info' })).toBe('low');
  });
});

describe('classifyHeartbeatSeverity', () => {
  it('rates silenced critical, a real gap medium, quiet idle and active low', () => {
    expect(classifyHeartbeatSeverity({ state: 'silenced', reason: 'heartbeat-stale' })).toBe(
      'critical',
    );
    expect(classifyHeartbeatSeverity({ state: 'idle', reason: 'docker-unreachable' })).toBe(
      'medium',
    );
    expect(classifyHeartbeatSeverity({ state: 'idle', reason: 'host-collector-stale' })).toBe(
      'medium',
    );
    expect(classifyHeartbeatSeverity({ state: 'idle', reason: 'starting' })).toBe('low');
    expect(classifyHeartbeatSeverity({ state: 'idle', reason: 'feed-not-wired' })).toBe('low');
    expect(classifyHeartbeatSeverity({ state: 'idle', reason: null })).toBe('low');
    expect(classifyHeartbeatSeverity({ state: 'active', reason: null })).toBe('low');
  });
});

// A tiny evaluator for exactly the operators the Mongo expression uses, so the aggregation's
// copy of the rule is proven equal to the pure function without a database.
type Doc = Record<string, unknown>;

function field(doc: Doc, path: string): unknown {
  return path
    .replace(/^\$/, '')
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        typeof value === 'object' && value !== null ? (value as Doc)[key] : undefined,
      doc,
    );
}

function evaluate(expr: unknown, doc: Doc): unknown {
  if (typeof expr === 'string') return expr.startsWith('$') ? field(doc, expr) : expr;
  if (Array.isArray(expr)) return expr.map((item) => evaluate(item, doc));
  if (typeof expr !== 'object' || expr === null) return expr;
  const [operator, raw] = Object.entries(expr as Doc)[0] ?? [];
  const args = raw as unknown;
  const list = (): unknown[] => (args as unknown[]).map((item) => evaluate(item, doc));
  switch (operator) {
    case '$ifNull': {
      const [value, fallback] = list();
      return value ?? fallback;
    }
    case '$eq': {
      const [a, b] = list();
      return a === b;
    }
    case '$gte': {
      const [a, b] = list();
      return (a as number) >= (b as number);
    }
    case '$in': {
      const [value, set] = list();
      return (set as unknown[]).includes(value);
    }
    case '$and':
      return list().every(Boolean);
    case '$or':
      return list().some(Boolean);
    case '$not':
      return !list()[0];
    case '$isNumber':
      return typeof evaluate(Array.isArray(args) ? args[0] : args, doc) === 'number';
    case '$cond': {
      const [test, yes, no] = args as unknown[];
      return evaluate(test, doc) ? evaluate(yes, doc) : evaluate(no, doc);
    }
    case '$regexMatch': {
      const { input, regex, options } = args as { input: unknown; regex: string; options: string };
      return new RegExp(regex, options).test(String(evaluate(input, doc)));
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

describe('the Mongo severity expression', () => {
  it.each(CASES)('agrees with the pure function: $name', ({ input }) => {
    const doc: Doc = {
      source: input.source,
      severity: input.severity,
      rawEvidence: input.rawEvidence,
    };
    expect(evaluate(buildSeverityClassExpression(), doc)).toBe(classifyEventSeverity(input));
  });
});
