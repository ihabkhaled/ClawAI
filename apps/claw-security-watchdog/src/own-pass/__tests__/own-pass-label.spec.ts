import { describe, expect, it } from 'vitest';
import type { WatchdogEvent } from '../../shared/event-bus';
import { ownWorkLabel } from '../own-pass-label';
import type { AcceptedPass } from '../own-pass-label.types';
import { OwnPassActor, OwnPassScope } from '../own-pass.types';

const ISSUED_AT = Date.UTC(2027, 0, 1, 10, 0, 0);
const EXPIRES_AT = ISSUED_AT + 30 * 60_000;
const INSIDE = new Date(ISSUED_AT + 60_000).toISOString();

export function pass(scopes: OwnPassScope[], overrides: Partial<AcceptedPass> = {}): AcceptedPass {
  return {
    pass: {
      v: 1,
      actor: OwnPassActor.Claude,
      scopes,
      issuedAt: ISSUED_AT,
      expiresAt: EXPIRES_AT,
      nonce: 'abcdefghijklmnopqrst',
      ...overrides.pass,
    },
    fromAddress: '198.51.100.7',
    ...overrides,
  };
}

export function event(overrides: Partial<WatchdogEvent> = {}): WatchdogEvent {
  return {
    id: 'e-1',
    domain: 'log',
    severity: 'suspicious',
    source: '198.51.100.7',
    detectedAt: INSIDE,
    summary: 'something happened',
    rawEvidence: { kind: 'file-changed' },
    ...overrides,
  };
}

describe('the pass window', () => {
  it('labels an event inside the window', () => {
    expect(ownWorkLabel(event(), [pass([OwnPassScope.Server])])).toBe(OwnPassActor.Claude);
  });

  it('accepts the exact issuedAt and expiresAt edges', () => {
    const passes = [pass([OwnPassScope.Server])];
    expect(ownWorkLabel(event({ detectedAt: new Date(ISSUED_AT).toISOString() }), passes)).toBe(
      OwnPassActor.Claude,
    );
    expect(ownWorkLabel(event({ detectedAt: new Date(EXPIRES_AT).toISOString() }), passes)).toBe(
      OwnPassActor.Claude,
    );
  });

  it('never labels an event before the pass was issued', () => {
    const early = new Date(ISSUED_AT - 1).toISOString();
    expect(ownWorkLabel(event({ detectedAt: early }), [pass([OwnPassScope.Server])])).toBeNull();
  });

  it('never labels an event after the pass expired', () => {
    const late = new Date(EXPIRES_AT + 1).toISOString();
    expect(ownWorkLabel(event({ detectedAt: late }), [pass([OwnPassScope.Server])])).toBeNull();
  });

  it('never labels an event whose time is unreadable', () => {
    expect(
      ownWorkLabel(event({ detectedAt: 'not a date' }), [pass([OwnPassScope.Server])]),
    ).toBeNull();
  });

  it('needs at least one pass', () => {
    expect(ownWorkLabel(event(), [])).toBeNull();
  });
});

describe('domain to scope', () => {
  const cases: [WatchdogEvent['domain'], OwnPassScope][] = [
    ['db-postgres', OwnPassScope.Database],
    ['db-redis', OwnPassScope.Database],
    ['db-mongo', OwnPassScope.Database],
    ['container', OwnPassScope.Container],
    ['log', OwnPassScope.Server],
    ['nginx', OwnPassScope.Web],
    ['network', OwnPassScope.Web],
  ];
  for (const [domain, scope] of cases) {
    it(`${domain} is labelled by a ${scope} pass`, () => {
      expect(ownWorkLabel(event({ domain }), [pass([scope])])).toBe(OwnPassActor.Claude);
    });
    it(`${domain} is not labelled by a pass without the ${scope} scope`, () => {
      const other = scope === OwnPassScope.Server ? OwnPassScope.Container : OwnPassScope.Server;
      expect(ownWorkLabel(event({ domain }), [pass([other])])).toBeNull();
    });
  }

  it('never labels a domain that has no scope at all', () => {
    const allScopes = Object.values(OwnPassScope);
    for (const domain of ['mcp', 'cert', 'vuln'] as const) {
      expect(ownWorkLabel(event({ domain }), [pass(allScopes)])).toBeNull();
    }
  });
});

describe('web scope needs our own source address', () => {
  it('labels an nginx event from the pass address', () => {
    const e = event({ domain: 'nginx', source: '198.51.100.7' });
    expect(ownWorkLabel(e, [pass([OwnPassScope.Web])])).toBe(OwnPassActor.Claude);
  });

  it('never labels a web event from another address', () => {
    const e = event({ domain: 'network', source: '203.0.113.9' });
    expect(ownWorkLabel(e, [pass([OwnPassScope.Web])])).toBeNull();
  });

  it('compares addresses in canonical form', () => {
    const p = pass([OwnPassScope.Web], { fromAddress: '2001:0DB8:0:0:0:0:0:1' });
    const e = event({ domain: 'nginx', source: '2001:db8::1' });
    expect(ownWorkLabel(e, [p])).toBe(OwnPassActor.Claude);
  });

  it('never matches an address that is not an IP', () => {
    const p = pass([OwnPassScope.Web], { fromAddress: 'not-an-ip' });
    const e = event({ domain: 'nginx', source: 'not-an-ip' });
    expect(ownWorkLabel(e, [p])).toBeNull();
  });

  it('needs no address when the source is not one', () => {
    const e = event({ domain: 'log', source: 'host:auth.log' });
    expect(ownWorkLabel(e, [pass([OwnPassScope.Server])])).toBe(OwnPassActor.Claude);
  });
});

describe('forbidden evidence kinds', () => {
  const allScopes = Object.values(OwnPassScope);
  const forbidden = [
    'attack-served',
    'success-after-attack',
    'probe-succeeded',
    'credential-attack-succeeded',
    'injection-shaped-query',
    'watchers-silenced',
  ];
  for (const kind of forbidden) {
    it(`never labels a ${kind} event`, () => {
      const e = event({ rawEvidence: { kind } });
      expect(ownWorkLabel(e, [pass(allScopes)])).toBeNull();
    });
    it(`never labels a event whose joined kind contains ${kind}`, () => {
      const joined = event({ domain: 'container', rawEvidence: { kind: `file-changed+${kind}` } });
      expect(ownWorkLabel(joined, [pass(allScopes)])).toBeNull();
    });
  }

  it('still labels an ordinary kind next to a forbidden one', () => {
    const e = event({
      domain: 'container',
      rawEvidence: { kind: 'image-pulled+container-started' },
    });
    expect(ownWorkLabel(e, [pass(allScopes)])).toBe(OwnPassActor.Claude);
  });

  it('ignores a kind that is not text', () => {
    const e = event({ rawEvidence: { kind: 42 } });
    expect(ownWorkLabel(e, [pass([OwnPassScope.Server])])).toBe(OwnPassActor.Claude);
  });
});

describe('several passes', () => {
  it('picks the earliest issued pass and names its actor', () => {
    const later = pass([OwnPassScope.Server], {
      pass: {
        v: 1,
        actor: OwnPassActor.Owner,
        scopes: [OwnPassScope.Server],
        issuedAt: ISSUED_AT + 1,
        expiresAt: EXPIRES_AT,
        nonce: 'abcdefghijklmnopqrst',
      },
    });
    const earlier = pass([OwnPassScope.Server], {
      pass: {
        v: 1,
        actor: OwnPassActor.Codex,
        scopes: [OwnPassScope.Server],
        issuedAt: ISSUED_AT,
        expiresAt: EXPIRES_AT,
        nonce: 'abcdefghijklmnopqrst',
      },
    });
    expect(ownWorkLabel(event(), [later, earlier])).toBe(OwnPassActor.Codex);
  });

  it('skips a pass whose scope or window does not fit and uses one that does', () => {
    const wrongScope = pass([OwnPassScope.Container]);
    const expired = pass([OwnPassScope.Server], {
      pass: {
        v: 1,
        actor: OwnPassActor.Owner,
        scopes: [OwnPassScope.Server],
        issuedAt: ISSUED_AT - 600_000,
        expiresAt: ISSUED_AT - 1,
        nonce: 'abcdefghijklmnopqrst',
      },
    });
    expect(ownWorkLabel(event(), [wrongScope, expired, pass([OwnPassScope.Server])])).toBe(
      OwnPassActor.Claude,
    );
  });
});

describe('labelling changes nothing else', () => {
  it('leaves the event exactly as it was, whatever the severity', () => {
    for (const severity of ['info', 'suspicious', 'confirmed-threat'] as const) {
      const e = event({ severity });
      const before = JSON.stringify(e);
      ownWorkLabel(e, [pass([OwnPassScope.Server])]);
      expect(JSON.stringify(e)).toBe(before);
      expect(e.severity).toBe(severity);
    }
  });
});

describe('an address is never borrowed', () => {
  it('does not label a log event from another address under a server pass', () => {
    const attack = event({ domain: 'log', source: '203.0.113.9' });
    expect(ownWorkLabel(attack, [pass([OwnPassScope.Server])])).toBeNull();
  });
});
