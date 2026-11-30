import { assertSafeRequestUrl, declaredHost } from '../request-url.utility';

describe('assertSafeRequestUrl refuses every spelling of a metadata endpoint', () => {
  it.each([
    'http://169.254.169.254/latest',
    'http://2852039166/latest',
    'http://metadata.google.internal./computeMetadata',
    'http://[fd00:ec2::254]/latest',
    'http://[FD00:EC2:0:0:0:0:0:254]/latest',
    'http://[::ffff:169.254.169.254]/latest',
    'http://[::ffff:a9fe:a9fe]/latest',
    'http://[::a9fe:a9fe]/latest',
    'http://[64:ff9b::a9fe:a9fe]/latest',
    'http://[2002:a9fe:a9fe::]/latest',
    'http://100.100.100.200/latest',
    'http://192.0.0.192/opc',
    'http://[::ffff:100.100.100.200]/latest',
  ])('refuses %s even when the caller declares it', (url) => {
    expect(() => assertSafeRequestUrl(url, declaredHost(url))).toThrow(/metadata/u);
  });

  it.each([
    'http://127.0.0.1:11434/api/tags',
    'http://ollama-service:11434/api/tags',
    'http://10.0.0.5:8080/v1',
    'http://[::1]:11434/v1',
    'http://[fd12::5]/v1',
  ])('keeps a declared self-hosted runtime %s reachable', (url) => {
    expect(() => assertSafeRequestUrl(url, declaredHost(url))).not.toThrow();
  });
});
