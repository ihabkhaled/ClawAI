import { describe, expect, it } from 'vitest';

import { classifyMcpHost, isInternalHostClass } from '../host-class.js';

describe('classifyMcpHost', () => {
  it.each([
    ['mcp.example.com', 'public'],
    ['169.254.169.254', 'link-local'],
    ['metadata.google.internal', 'metadata'],
    ['100.100.100.200', 'metadata'],
    ['100.64.0.1', 'private'],
    ['127.0.0.1', 'loopback'],
    ['localhost', 'loopback'],
    ['localhost:3000', 'localhost-port'],
    ['[::1]:8080', 'loopback'],
    ['::ffff:10.0.0.5', 'private'],
    ['fe80::1', 'link-local'],
    ['10.1.2.3', 'private'],
    ['172.20.0.4', 'private'],
    ['172.32.0.4', 'raw-ip'],
    ['192.168.1.1', 'private'],
    ['8.8.8.8', 'raw-ip'],
    ['db.internal', 'private'],
    ['evil.com;rm -rf /', 'shell-metacharacters'],
    ['a.com$(id)', 'shell-metacharacters'],
    ['', 'public'],
  ])('%s -> %s', (host, expected) => {
    expect(classifyMcpHost(host)).toBe(expected);
  });

  it('treats only internal classes as internal', () => {
    expect(isInternalHostClass('private')).toBe(true);
    expect(isInternalHostClass('raw-ip')).toBe(false);
    expect(isInternalHostClass('public')).toBe(false);
  });
});
