import {
  HEADLESS_BROWSER_ENDPOINT,
  HEADLESS_BROWSER_PORT,
} from '../../constants/headless-fetch.constants';
import {
  buildHeadlessLaunchOptions,
  parseHeadlessEgressProxy,
} from '../headless-browser-launch.utility';

describe('headless browser launch (TD-047)', () => {
  describe('parseHeadlessEgressProxy', () => {
    it('accepts the egress proxy address', () => {
      expect(parseHeadlessEgressProxy('http://10.213.81.2:3128').hostname).toBe('10.213.81.2');
    });

    it.each([undefined, '', 'socks5://10.213.81.2:1080', 'https://proxy:3128', 'ftp://x/'])(
      'refuses %s: the browser never starts without its proxy',
      (value) => {
        expect(() => parseHeadlessEgressProxy(value)).toThrow();
      },
    );
  });

  describe('buildHeadlessLaunchOptions', () => {
    const options = buildHeadlessLaunchOptions(new URL('http://10.213.81.2:3128'));

    it('sends every request to the proxy, loopback included', () => {
      expect(options.proxy).toEqual({ server: 'http://10.213.81.2:3128', bypass: '<-loopback>' });
    });

    it('lets the browser resolve no name but the proxy', () => {
      expect(options.args).toContain('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 10.213.81.2');
    });

    it('allows WebRTC no UDP past the proxy', () => {
      expect(options.args).toContain('--force-webrtc-ip-handling-policy=disable_non_proxied_udp');
      expect(options.args).toContain('--webrtc-ip-handling-policy=disable_non_proxied_udp');
    });

    it('keeps the proxy host out of the resolver rule brackets for an IPv6 proxy', () => {
      const v6 = buildHeadlessLaunchOptions(new URL('http://[fd00::2]:3128'));
      expect(v6.args.join(' ')).toContain('EXCLUDE fd00::2');
    });

    it('never adds a bypass list entry, whatever the proxy is', () => {
      expect(options.proxy.bypass).not.toMatch(/localhost|127\.|\*/u);
    });
  });

  describe('the container address', () => {
    it('names the container by a constant address', () => {
      expect(HEADLESS_BROWSER_ENDPOINT).toBe(
        `ws://research-browser:${String(HEADLESS_BROWSER_PORT)}/browser`,
      );
    });
  });
});
