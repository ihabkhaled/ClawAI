import { EgressBlockReason } from '../../../common/enums/egress-block-reason.enum';
import { EgressErrorCode } from '../../../common/enums/egress-error-code.enum';
import { McpFailureKind } from '../../../common/enums/mcp-failure-kind.enum';
import { mcpFailureFromEgress } from '../../mcp-servers/utilities/mcp-failure-from-egress.utility';
import { EgressError } from '../errors/egress.error';
import {
  internalHostOf,
  isInternalEgressRefusal,
} from '../utilities/internal-egress-refusal.utility';

describe('isInternalEgressRefusal', () => {
  it('is true for a DNS answer that is not public', () => {
    expect(
      isInternalEgressRefusal(new EgressError(EgressErrorCode.BLOCKED_ADDRESS, 'h -> 10.0.0.1')),
    ).toBe(true);
  });

  it.each([
    EgressBlockReason.IP_LITERAL,
    EgressBlockReason.LOCAL_NAME,
    EgressBlockReason.SINGLE_LABEL,
    EgressBlockReason.NUMERIC_TLD,
  ])('is true for a syntax refusal that says the host is internal: %s', (reason) => {
    expect(
      isInternalEgressRefusal(new EgressError(EgressErrorCode.BLOCKED_URL, reason, reason)),
    ).toBe(true);
  });

  it.each([
    EgressBlockReason.TOO_LONG,
    EgressBlockReason.CONTROL_CHARACTERS,
    EgressBlockReason.UNPARSEABLE,
    EgressBlockReason.SCHEME,
    EgressBlockReason.USERINFO,
    EgressBlockReason.FRAGMENT,
    EgressBlockReason.PORT,
  ])('is false for a refusal that says nothing about the host: %s', (reason) => {
    expect(
      isInternalEgressRefusal(new EgressError(EgressErrorCode.BLOCKED_URL, reason, reason)),
    ).toBe(false);
  });

  it.each([
    EgressErrorCode.DNS_FAILURE,
    EgressErrorCode.TIMEOUT,
    EgressErrorCode.NETWORK,
    EgressErrorCode.HOST_NOT_ALLOWED,
    EgressErrorCode.REDIRECT_BLOCKED,
  ])('is false for %s', (code) => {
    expect(isInternalEgressRefusal(new EgressError(code))).toBe(false);
  });

  it('is false for anything that is not an EgressError', () => {
    expect(isInternalEgressRefusal(new Error('EGRESS_BLOCKED_ADDRESS'))).toBe(false);
    expect(isInternalEgressRefusal(null)).toBe(false);
  });
});

describe('internalHostOf', () => {
  it.each([
    ['http://169.254.169.254/latest/', '169.254.169.254'],
    ['https://127.0.0.1:8443/mcp', '127.0.0.1'],
    ['https://0x7f.1/mcp', '127.0.0.1'],
    ['https://2130706433/mcp', '127.0.0.1'],
    ['https://[::1]/mcp', '[::1]'],
    ['https://localhost/mcp', 'localhost'],
    ['https://redis/mcp', 'redis'],
    ['https://printer.local/mcp', 'printer.local'],
    ['ftp://user:pass@192.168.0.1:21/x', '192.168.0.1'],
  ])('names the internal host of %s', (raw, host) => {
    expect(internalHostOf(raw)).toBe(host);
  });

  it.each([
    'https://mcp.example.com/mcp',
    'http://mcp.example.com/mcp',
    'https://mcp.example.com:22/mcp',
    'https://user:pass@mcp.example.com/mcp',
    'not a url',
    '',
  ])('is null for a public host or a string that is no URL: %s', (raw) => {
    expect(internalHostOf(raw)).toBeNull();
  });
});

describe('mcpFailureFromEgress carries the internal verdict', () => {
  it('marks a blocked address and an internal-looking URL, and nothing else', () => {
    expect(
      mcpFailureFromEgress(new EgressError(EgressErrorCode.BLOCKED_ADDRESS, 'h -> 10.0.0.1')),
    ).toMatchObject({ kind: McpFailureKind.UNREACHABLE, blockedInternal: true });
    expect(
      mcpFailureFromEgress(
        new EgressError(EgressErrorCode.BLOCKED_URL, 'LOCAL_NAME', EgressBlockReason.LOCAL_NAME),
      ),
    ).toMatchObject({ blockedInternal: true });
    for (const code of [
      EgressErrorCode.DNS_FAILURE,
      EgressErrorCode.NETWORK,
      EgressErrorCode.TIMEOUT,
      EgressErrorCode.REDIRECT_BLOCKED,
    ]) {
      expect(mcpFailureFromEgress(new EgressError(code))).toMatchObject({
        blockedInternal: false,
      });
    }
    expect(mcpFailureFromEgress(new Error('boom')).blockedInternal).toBe(false);
  });
});
