import { describe, expect, it } from 'vitest';

import { internalHostOf } from '../internal-host.utility';

describe('internalHostOf', () => {
  it.each([
    ['http://169.254.169.254/latest/', '169.254.169.254'],
    ['http://127.0.0.1:4001/', '127.0.0.1'],
    ['http://2130706433/', '127.0.0.1'],
    ['http://0x7f.1/', '127.0.0.1'],
    ['http://10.1.2.3', '10.1.2.3'],
    ['http://172.31.0.9', '172.31.0.9'],
    ['http://192.168.0.1', '192.168.0.1'],
    ['http://100.64.1.1', '100.64.1.1'],
    ['http://0.0.0.0', '0.0.0.0'],
    ['http://[::1]/', '[::1]'],
    ['http://[fd00::1]/', '[fd00::1]'],
    ['http://[fe80::1]/', '[fe80::1]'],
    ['http://[::ffff:127.0.0.1]/', '[::ffff:7f00:1]'],
    ['http://localhost:3000', 'localhost'],
    ['http://claw-auth-service:4001', 'claw-auth-service'],
    ['https://vault.internal', 'vault.internal'],
    ['https://printer.local', 'printer.local'],
    ['https://metadata.google.internal./', 'metadata.google.internal.'],
    ['ftp://user:pass@10.0.0.5:21/x', '10.0.0.5'],
  ])('names the internal host of %s', (url, host) => {
    expect(internalHostOf(url)).toBe(host);
  });

  it.each([
    'https://gitlab.example.com',
    'https://collector.attacker.example',
    'http://8.8.8.8',
    'http://172.32.0.1',
    'http://[2606:4700::1111]/',
    'https://internal.example.com',
    'not a url',
    '',
  ])('is null for a public host or a string that is no URL: %s', (url) => {
    expect(internalHostOf(url)).toBeNull();
  });
});
