import { providerImageDownloadHosts } from '../provider-image-download.utility';

describe('providerImageDownloadHosts SSRF ranges', () => {
  it.each([
    '100.64.0.1',
    '192.0.0.192',
    '192.0.2.1',
    '198.18.0.1',
    '224.0.0.1',
    '[::]',
    '[::1]',
    '[fc00::1]',
    '[fe80::1]',
    '[fec0::1]',
    '[ff02::1]',
    '[::ffff:127.0.0.1]',
    '[::ffff:a9fe:a9fe]',
    '[::127.0.0.1]',
    '[64:ff9b::7f00:1]',
    '[64:ff9b:1::808:808]',
    '[2001::1]',
    '[2002:7f00:1::]',
    '[3fff::1]',
    '[fd00:ec2::254]',
    'localhost.',
    'api.localhost',
    'claw-auth-service',
    'vault.internal',
    'printer.local',
    'metadata.google.internal',
  ])('refuses the image host %s', (host) => {
    expect(() => providerImageDownloadHosts(`https://${host}/a.png`)).toThrow(
      /refusing a private image host/,
    );
  });

  it.each(['images.example.com', '8.8.8.8', '[2606:4700:4700::1111]'])(
    'declares the public image host %s',
    (host) => {
      expect([...providerImageDownloadHosts(`https://${host}/a.png`)]).toEqual([host]);
    },
  );
});
