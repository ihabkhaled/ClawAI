import { describe, expect, it } from 'vitest';

import { detectSuspiciousArguments } from '../suspicious-arguments.detector.js';
import { makeConnectionAttempt, makeToolInvocation } from './fixtures.js';

describe('detectSuspiciousArguments', () => {
  it('flags a path-traversal-shaped argument', () => {
    const event = makeToolInvocation({ args: { path: '../../etc/passwd' } });

    const findings = detectSuspiciousArguments([event]);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      kind: 'suspicious-tool-argument',
      severity: 'suspicious',
      source: event.targetId,
    });
    expect(findings[0]?.summary).toContain('path-traversal');
  });

  it('flags a command-injection-shaped argument', () => {
    const event = makeToolInvocation({ args: { query: 'hello; rm -rf /' } });

    const findings = detectSuspiciousArguments([event]);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.summary).toContain('command-injection');
  });

  it('flags a credential-shaped argument and never leaks the secret itself', () => {
    // Put together at run time: no key-shaped literal in the source.
    const secret = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
    const event = makeToolInvocation({ args: { note: `use key ${secret} please` } });

    const findings = detectSuspiciousArguments([event]);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.summary).toContain('credential-shaped');
    const serialized = JSON.stringify(findings[0]?.evidence);
    expect(serialized).not.toContain(secret);
  });

  it('finds a suspicious argument nested inside an object/array', () => {
    const event = makeToolInvocation({
      args: { options: { files: ['ok.txt', '../../../secrets.env'] } },
    });

    const findings = detectSuspiciousArguments([event]);

    expect(findings).toHaveLength(1);
    expect((findings[0]?.evidence as { matches: Array<{ path: string }> }).matches[0]?.path).toBe(
      'options.files[1]',
    );
  });

  it('does not flag an ordinary, benign argument', () => {
    const event = makeToolInvocation({ args: { city: 'Cairo', unit: 'celsius' } });

    expect(detectSuspiciousArguments([event])).toHaveLength(0);
  });

  it('ignores connection-attempt events (they carry no args)', () => {
    const event = makeConnectionAttempt();

    expect(detectSuspiciousArguments([event])).toHaveLength(0);
  });
});
