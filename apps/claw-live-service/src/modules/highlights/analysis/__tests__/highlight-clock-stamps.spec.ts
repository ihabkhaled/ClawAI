// Speech-to-text sometimes writes a running clock into the words ("00:04 seconds."). It was burned
// into captions, and its full stops made false sentence ends: a clip was cut at "approximately 11 |
// billion" (real chunk, 31:46 NASA show).
import { stripHighlightClockStamps } from '../utilities/highlight-clock-stamp.utility';

const REAL =
  '00:00 minutes. 00:01 seconds. Voyager 1 is is approximately 00:02 seconds. 13 and a half billion miles 00:03 seconds. from us here on Earth and Voyager 2 is approximately 00:04 seconds. 11 billion miles 00:05 seconds. from us here on Earth 00:06 seconds. And are we communicating with them 00:07 seconds. right now or soon? 00:08 seconds.';

describe('speech-to-text clock stamps', () => {
  it('takes a running clock out of the words, with its own full stops', () => {
    expect(stripHighlightClockStamps(REAL)).toBe(
      'Voyager 1 is is approximately 13 and a half billion miles from us here on Earth and Voyager 2 is approximately 11 billion miles from us here on Earth And are we communicating with them right now or soon?',
    );
    expect(stripHighlightClockStamps('00:00 signals of water. 00:01 All right.')).toBe(
      'signals of water. All right.',
    );
  });

  it.each([
    'With 0:07 left on the clock he scores, and again at 0:02.',
    'The launch is at 10:30 and the landing at 12:45.',
    'Only one stamp 00:12 here.',
    'Ratio 100:50 and 00:99 are not clocks.',
  ])('keeps real times in "%s"', (text) => {
    expect(stripHighlightClockStamps(text)).toBe(text);
  });

  // Real, an Arabic game stream: the clock came with no space between the stamps, so only the first
  // one matched and the rest stayed in the words a clip would burn.
  it.each([
    ['00:00 Oh, dat is echt00:0100:0200:0300:0400:0500:0600:0700:0800:09', 'Oh, dat is echt'],
    ['يلا 00:0100:02 بينا', 'يلا بينا'],
  ])('takes out stamps glued together in "%s"', (text, clean) => {
    expect(stripHighlightClockStamps(text)).toBe(clean);
  });

  it('stays fast on a hostile chunk', () => {
    const pumps = [
      `00:01${' '.repeat(4_000)}`.repeat(10),
      '00:0'.repeat(10_000),
      '00:11 '.repeat(5_000),
      '00:11'.repeat(5_000),
    ];
    const started = performance.now();
    for (const pump of pumps) stripHighlightClockStamps(pump);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
