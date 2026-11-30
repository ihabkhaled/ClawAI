import {
  isCloudMetadataHost,
  isInternalHostname,
  isPublicIpAddress,
  isPublicUrlHost,
  unbracketHost,
} from '../network-address.utility';

describe('isPublicIpAddress', () => {
  it.each([
    '0.0.0.0',
    '10.255.255.255',
    '100.64.0.0',
    '100.127.255.255',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.0',
    '172.31.255.255',
    '192.0.0.192',
    '192.0.2.1',
    '192.88.99.1',
    '192.168.0.1',
    '198.18.0.0',
    '198.19.255.255',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '[::1]',
    '0:0:0:0:0:0:0:1',
    '0000:0000:0000:0000:0000:FFFF:7F00:0001',
    '::ffff:127.0.0.1',
    '::ffff:a9fe:a9fe',
    '::127.0.0.1',
    '::8.8.8.8',
    '64:ff9b::7f00:1',
    '64:ff9b::10.0.0.1',
    '64:ff9b:1::808:808',
    '100::1',
    '100:0:0:1::1',
    '2001::1',
    '2001:1ff:ffff::1',
    '2001:db8::1',
    '2002::1',
    '2002:808:808::1',
    '3fff::1',
    '3fff:fff:ffff::1',
    '4000::1',
    '5f00::1',
    'fc00::1',
    'fdff::1',
    'fe80::1',
    'fe80::1%eth0',
    'febf::1',
    'fec0::1',
    'ff02::1',
  ])('refuses %s', (address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });

  it.each([
    '1.1.1.1',
    '100.63.255.255',
    '100.128.0.1',
    '172.15.255.255',
    '172.32.0.1',
    '198.17.255.255',
    '198.20.0.1',
    '223.255.255.255',
    '2000::1',
    '2001:200::1',
    '2001:4860:4860::8888',
    '2606:4700:4700::1111',
    '[2606:4700:4700::1111]',
    '2001:db9::1',
    '2003::1',
    '3fff:1000::1',
    '::ffff:8.8.8.8',
    '::ffff:808:808',
    '64:ff9b::808:808',
  ])('allows %s', (address) => {
    expect(isPublicIpAddress(address)).toBe(true);
  });

  it.each(['', 'example.com', '2130706433', '0x7f.0.0.1', '1.2.3', ':::'])(
    'fails closed on the non-address %j',
    (value) => {
      expect(isPublicIpAddress(value)).toBe(false);
    },
  );
});

describe('isCloudMetadataHost', () => {
  it.each([
    '169.254.169.254',
    '100.100.100.200',
    '192.0.0.192',
    'fd00:ec2::254',
    '[FD00:0EC2:0:0:0:0:0:0254]',
    '[::ffff:a9fe:a9fe]',
    '::a9fe:a9fe',
    '64:ff9b::a9fe:a9fe',
    '2002:a9fe:a9fe::',
    'METADATA.google.internal',
    'metadata.goog.',
  ])('recognises %s', (host) => {
    expect(isCloudMetadataHost(host)).toBe(true);
  });

  it.each(['10.0.0.1', '::1', 'fd00:ec2::255', 'example.com', 'metadata.example.com'])(
    'does not flag %s',
    (host) => {
      expect(isCloudMetadataHost(host)).toBe(false);
    },
  );
});

describe('isInternalHostname', () => {
  it.each([
    'localhost',
    'LOCALHOST.',
    'localhost.localdomain',
    'a.localhost',
    'printer.local',
    'vault.internal..',
    'wiki.intranet',
    'router.lan',
    'nas.home.arpa',
    'claw-auth-service',
  ])('treats %s as internal', (host) => {
    expect(isInternalHostname(host)).toBe(true);
  });

  it.each(['example.com', 'example.com.', 'local.example.com', 'internal.example.org'])(
    'treats %s as external',
    (host) => {
      expect(isInternalHostname(host)).toBe(false);
    },
  );
});

describe('isPublicUrlHost', () => {
  it.each(['example.com', 'fd-models.example.com', '8.8.8.8', '[2606:4700:4700::1111]'])(
    'allows %s',
    (host) => {
      expect(isPublicUrlHost(host)).toBe(true);
    },
  );

  it.each(['', '.', '[::1]', '10.0.0.1', 'localhost.', 'metadata.goog', 'redis'])(
    'refuses %j',
    (host) => {
      expect(isPublicUrlHost(host)).toBe(false);
    },
  );

  it('judges the hostname a URL parser produced from a numeric spelling', () => {
    expect(isPublicUrlHost(new URL('http://2130706433/').hostname)).toBe(false);
    expect(isPublicUrlHost(new URL('http://0x7f.1/').hostname)).toBe(false);
    expect(isPublicUrlHost(new URL('http://0177.0.0.1./').hostname)).toBe(false);
  });
});

describe('unbracketHost', () => {
  it('strips one pair of brackets and leaves anything else', () => {
    expect(unbracketHost('[::1]')).toBe('::1');
    expect(unbracketHost('example.com')).toBe('example.com');
    expect(unbracketHost('[broken')).toBe('[broken');
  });
});
