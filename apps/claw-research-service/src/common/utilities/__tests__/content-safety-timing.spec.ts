import { describe, expect, it } from 'vitest';

import { SECRET_PATTERNS } from '../../constants/content-safety.constants';
import { redactSecrets } from '../content-safety.utility';

/** Fetched pages are hostile text: every redaction pattern must stay linear on them. */
describe('secret redaction on hostile text', () => {
  const prefixes = [
    'secret:',
    'password:',
    'api_key:',
    'password: ',
    'password=',
    'api_key = ',
    'Bearer ',
    'sk-',
    'xoxb-',
    'AIza',
    'ghp_',
    'aws_secret_access_key=',
  ];

  it.each(prefixes)('stays fast on 200 KB of repeated "%s"', (prefix) => {
    const text = prefix.repeat(Math.ceil(200_000 / prefix.length));
    const startedAt = performance.now();

    redactSecrets(text);

    expect(performance.now() - startedAt).toBeLessThan(500);
    expect(SECRET_PATTERNS.length).toBeGreaterThan(0);
  });

  it('still redacts a named value that holds a digit, and leaves prose alone', () => {
    expect(redactSecrets(`password: ${'hunter'}2x`).text).toBe('[REDACTED]');
    expect(redactSecrets('secret: of the old masters').text).toBe('secret: of the old masters');
  });
});
