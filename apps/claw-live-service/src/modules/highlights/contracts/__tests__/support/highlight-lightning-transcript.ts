// Real data: the first four speech-to-text chunks of NASA ScienceCasts "Observing Lightning from
// the International Space Station" (youtube.com/watch?v=KRTJyDkb0EU, Creative Commons Attribution),
// as the first real job stored them, with the pauses measured in the same audio. The sentence gaps
// below come from an independent word-timestamp transcription of that audio.

import type { HighlightPause, HighlightSpeechSegment } from '../../types/highlight-speech.types';

function pauses(values: readonly (readonly [number, number])[]): HighlightPause[] {
  return values.map(([startMs, endMs]) => ({ startMs, endMs }));
}

export const LIGHTNING_SEGMENTS: readonly HighlightSpeechSegment[] = [
  {
    startMs: 0,
    endMs: 29_000,
    text: "If you're on the ground during a thunderstorm, you might witness a spectacular show of lightning. But if you're observing that same thunderstorm from the vantage point of the International Space Station, you might see a bolt of energy shooting up from the clouds. And it might be red, or blue, or even green. These particle bursts are like nothing seen from the ground, and may prove useful to predict weather outcomes more precisely.",
    pauses: pauses([
      [0, 1_440],
      [3_720, 4_160],
      [6_700, 7_820],
      [12_720, 13_520],
      [16_660, 17_240],
      [18_080, 18_800],
      [19_160, 19_880],
      [20_500, 21_600],
      [25_080, 25_480],
    ]),
  },
  {
    startMs: 27_500,
    endMs: 56_500,
    text: 'Better understand changes to our climate and increase the safety of planes and ships approaching dangerous storms. They have names that sound like they were taken from a fantasy novel. Blue jet, gigantic jet, red sprite, halos and elves. But all belong to a more scientific sounding',
    pauses: pauses([
      [29_000, 29_880],
      [32_100, 32_460],
      [36_540, 36_800],
      [36_980, 37_220],
      [42_100, 42_740],
      [42_780, 43_940],
      [47_140, 47_960],
      [48_620, 49_120],
      [50_000, 50_640],
      [51_300, 51_780],
      [53_180, 53_840],
    ]),
  },
  {
    startMs: 55_000,
    endMs: 84_000,
    text: "more scientifically sounding family, transient luminous events or TLEs. Flashes and glows that appear above storms that are results of activity occurring in and below those storms. Dr. Timothy Lang is a lead research aerospace technologist at NASA's Marshall Space Flight Center. He explains how two key observational instruments aboard the orbiting laboratory are helping scientists better understand these color",
    pauses: pauses([
      [56_880, 57_400],
      [60_320, 61_340],
      [63_940, 64_340],
      [67_960, 68_200],
      [68_380, 69_660],
      [75_180, 76_100],
      [80_500, 80_940],
    ]),
  },
  {
    startMs: 82_500,
    endMs: 111_500,
    text: "understand these colorful bursts of energy. We use the lightning imaging sensor or LIS to map lightning in two dimensions with global scale coverage. It shows us where the thunderstorms are taking place and how powerful each one is based on the size of its lightning flashes. So, it's akin to a macro camera. Another instrument, the atmosphere space interactions monitor or ASIM, is operated by the European",
    pauses: pauses([
      [85_100, 86_780],
      [88_740, 89_000],
      [89_680, 90_120],
      [93_420, 94_580],
      [97_160, 97_620],
      [101_420, 101_800],
      [104_180, 105_480],
      [106_340, 106_620],
      [109_640, 109_980],
    ]),
  },
];

/** `[end of the sentence, start of the next]` in ms, from the independent word timestamps. */
export const LIGHTNING_SENTENCE_GAPS: readonly (readonly [number, number])[] = [
  [6_660, 7_520],
  [16_420, 17_100],
  [20_400, 21_540],
  // A real 0.9 s stop both speech models punctuate; the official captions write a comma here.
  [28_880, 30_000],
  [36_680, 43_540],
  [47_220, 48_040],
  [52_880, 53_740],
  [60_260, 61_340],
  [68_100, 69_340],
  [75_140, 75_880],
  [85_040, 86_200],
  [93_460, 94_480],
  [101_080, 102_000],
  [104_120, 105_240],
];
