import { highlightIsoDurationSeconds } from '../utilities/highlight-youtube-length.utility';

describe('highlightIsoDurationSeconds', () => {
  it.each([
    ['PT1H2M3S', 3723],
    ['PT45S', 45],
    ['PT10M', 600],
    ['PT2H', 7200],
    ['P1DT1S', 86_401],
    ['PT0S', null],
    ['P0D', null],
    ['', null],
    ['1:02:03', null],
    ['PT1H-2M', null],
    ['PT99999H', null],
    [undefined, null],
  ])('reads %s as %s', (value, seconds) => {
    expect(highlightIsoDurationSeconds(value)).toBe(seconds);
  });
});
