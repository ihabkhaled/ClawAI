import { describe, expect, it } from 'vitest';

import { highlightClipPhrases } from '../utilities/highlight-caption-timing.utility';

// Found on the first real job (2026-11-30): a transcript line is a whole chunk of up to 29 s. A cut
// that starts or ends inside one used to keep the WHOLE text and squeeze it into the overlap, so
// the video showed sentences nobody says in it. The texts and times below are that job's.
const FIRST = {
  startMs: 104_000,
  endMs: 127_000,
  language: 'en',
  text:
    'But what happens when you light a candle say on the International Space Station? In microgravity, ' +
    'flames burn differently. They form little spheres, says Williams. Space station flame balls turn ' +
    'out to be wonderful mini labs for combustion research. Unlike flames on Earth, which expand ' +
    'greedily when they need more fuel, flame balls let the oxygen come to them.',
};
const SECOND = {
  startMs: 127_000,
  endMs: 145_500,
  language: 'en',
  text:
    "Oxygen and fuel combine in a narrow zone at the surface of the sphere. Not hither and yon throughout the flame. It's a much simpler system. " +
    'Recently, Williams and colleagues were doing a space station experiment called Flex to learn how to put out fires in microgravity, when they came across something odd.',
};

const said = (phrases: ReturnType<typeof highlightClipPhrases>): string =>
  phrases.map((phrase) => phrase.text).join(' ');

describe('captions of a cut that starts or ends inside a transcript line', () => {
  it('drops the words spoken before the cut starts', () => {
    const phrases = highlightClipPhrases([FIRST], { startMs: 114_850, durationMs: 21_450 });

    // Heard in the clip (checked with a second speech model).
    expect(said(phrases)).toContain('wonderful mini labs for combustion research');
    expect(said(phrases)).toContain('flame balls let the oxygen come to them.');
    // Spoken before the clip begins.
    expect(said(phrases)).not.toContain('light a candle');
    expect(said(phrases)).not.toContain('In microgravity');
  });

  it('keeps only the tail of a line the cut starts near the end of, at a readable pace', () => {
    const phrases = highlightClipPhrases([SECOND], { startMs: 143_000, durationMs: 23_300 });

    expect(said(phrases)).toContain('when they came across something odd.');
    expect(said(phrases)).not.toContain('Oxygen and fuel combine');
    // 2.5 s of the line are inside the cut: a couple of lines of text, not eighteen seconds of it.
    expect(said(phrases).length).toBeLessThan(90);
    expect(phrases[0]?.startMs).toBeLessThan(700);
    expect(phrases[0]?.endMs).toBeLessThanOrEqual(2_500);
  });

  it('drops the words spoken after the cut ends', () => {
    const phrases = highlightClipPhrases([FIRST], { startMs: 104_000, durationMs: 11_000 });

    expect(said(phrases)).toContain('But what happens when you light a candle');
    expect(said(phrases)).not.toContain('flame balls let the oxygen come to them');
    expect(phrases.at(-1)?.endMs).toBeLessThanOrEqual(11_000);
  });

  it('times the kept words where they are spoken, not at the edge of the cut', () => {
    // The cut starts 6 s before the line does and ends well after it.
    const phrases = highlightClipPhrases([FIRST], { startMs: 98_000, durationMs: 40_000 });

    expect(phrases).toEqual([{ startMs: 6_000, endMs: 29_000, text: FIRST.text, language: 'en' }]);
  });

  it('trims a line written without spaces by its words too', () => {
    const line = {
      startMs: 0,
      endMs: 20_000,
      language: 'ja',
      text: '宇宙ステーションでは炎は丸くなります。研究者はとても驚きました。燃料は見えない炎で燃え続けました。',
    };

    const phrases = highlightClipPhrases([line], { startMs: 13_000, durationMs: 7_000 });

    expect(said(phrases)).toContain('燃え続けました');
    expect(said(phrases)).not.toContain('宇宙ステーション');
  });

  it('leaves out a line whose words all fall outside the cut', () => {
    const phrases = highlightClipPhrases(
      [{ startMs: 0, endMs: 10_000, language: 'en', text: 'only one long sentence here' }],
      { startMs: 9_900, durationMs: 20_000 },
    );

    expect(phrases).toEqual([]);
  });
});
