import { describe, expect, it } from 'vitest';

import { redactMongoOperation, redactRedisCommand } from '../redaction';

describe('redactRedisCommand', () => {
  it('keeps the command name and only the configured number of shape args', () => {
    const result = redactRedisCommand('config', ['SET', 'maxmemory', 'super-secret-value-123']);

    expect(result.command).toBe('CONFIG');
    expect(result.argCount).toBe(3);
    expect(result.argShape).toEqual(['SET']);
    expect(result.valuesRedacted).toBe(true);
  });

  it('never leaks a full value even when it is the only arg kept as shape', () => {
    const longKey = 'x'.repeat(500);
    const result = redactRedisCommand('GET', [longKey], 1);

    expect(result.argShape[0]?.length).toBeLessThan(longKey.length);
    expect(result.argShape[0]).toContain('<truncated>');
  });

  it('does not flag valuesRedacted when there are no args beyond the shape preview', () => {
    const result = redactRedisCommand('FLUSHALL', []);
    expect(result.argCount).toBe(0);
    expect(result.argShape).toEqual([]);
    expect(result.valuesRedacted).toBe(false);
  });
});

describe('redactMongoOperation', () => {
  it('reduces an operation to namespace + count, dropping any document contents', () => {
    const result = redactMongoOperation({
      db: 'clawai',
      collection: 'users',
      opType: 'read',
      documentCount: 42,
    });

    expect(result).toEqual({ namespace: 'clawai.users', opType: 'read', documentCount: 42 });
    expect(Object.keys(result)).not.toContain('query');
    expect(Object.keys(result)).not.toContain('documents');
  });
});
