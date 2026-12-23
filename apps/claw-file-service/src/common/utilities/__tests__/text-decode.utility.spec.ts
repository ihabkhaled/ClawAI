import { FileSecurityManager } from '../../../modules/files/managers/file-security.manager';
import { ClamScanOutcome } from '../../enums/clam-scan-outcome.enum';
import { validateMagicBytes } from '../file-validator.utility';
import { decodeText, decodeUtf16 } from '../text-decode.utility';

const LITTLE = Buffer.from([0xff, 0xfe]);
const BIG = Buffer.from([0xfe, 0xff]);
const little = (text: string): Buffer => Buffer.concat([LITTLE, Buffer.from(text, 'utf16le')]);
const big = (text: string): Buffer => Buffer.concat([BIG, Buffer.from(text, 'utf16le').swap16()]);

const CALENDAR = 'BEGIN:VCALENDAR\r\nSUMMARY:موعد 会议 😀\r\nEND:VCALENDAR';

describe('decodeText', () => {
  it('reads both byte orders and leaves an odd last byte out', () => {
    expect(decodeText(little(CALENDAR))).toBe(CALENDAR);
    expect(decodeText(big(CALENDAR))).toBe(CALENDAR);
    expect(decodeText(Buffer.concat([little('ab'), Buffer.from([0x41])]))).toBe('ab');
    expect(decodeUtf16(Buffer.from(CALENDAR))).toBeNull();
  });

  it('writes a broken half of a pair as U+FFFD, as UTF-8 decoding does', () => {
    expect(decodeText(little('a\uD800b\uDC00'))).toBe('a\uFFFDb\uFFFD');
    expect(decodeText(big('a\uD800'))).toBe('a\uFFFD');
  });
});

describe('a UTF-16 mark is no way past the checks', () => {
  it.each([
    ['a program', Buffer.concat([LITTLE, Buffer.from('MZ\u0090\0\u0003', 'latin1')])],
    ['an archive', Buffer.concat([BIG, Buffer.from('504b0304', 'hex')])],
    ['the other byte order', Buffer.concat([BIG, Buffer.from(CALENDAR, 'utf16le')])],
    ['a zero character', little(`${CALENDAR}\0`)],
    ['UTF-8 behind the mark', Buffer.concat([LITTLE, Buffer.from(CALENDAR)])],
    ['a page', little('<script>alert(1)</script>')],
    ['no mark at all', Buffer.from(CALENDAR, 'utf16le')],
    ['only a mark', LITTLE],
  ])('refuses %s called a calendar', async (_name, bytes) => {
    expect((await validateMagicBytes(bytes, 'text/calendar')).valid).toBe(false);
  });

  it.each([
    ['little', little(CALENDAR)],
    ['big', big(CALENDAR)],
  ])('scans the very bytes it was given (%s endian)', async (_name, bytes) => {
    const scan = vi.fn().mockResolvedValue({
      clean: true,
      reason: 'clean',
      outcome: ClamScanOutcome.CLEAN,
    });
    const manager = new FileSecurityManager({ scan } as never);
    const before = Buffer.from(bytes);
    const { passed } = await manager.runAllChecks('a.ics', 'text/calendar', bytes);
    expect(passed).toBe(true);
    expect(scan.mock.calls[0]?.[0]).toBe(bytes);
    expect(bytes.equals(before)).toBe(true);
  });
});
