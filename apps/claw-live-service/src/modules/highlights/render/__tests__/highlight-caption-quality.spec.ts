import { HighlightRenditionAspect, Locale } from '@claw/shared-types';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import type {
  HighlightCaptionCorrectionReply,
  HighlightCaptionDocument,
} from '../types/highlight-caption.types';
import type { HighlightClipSpeechRequest } from '../types/highlight-clip-speech.types';
import { highlightAcceptedCorrections } from '../utilities/highlight-caption-correction.utility';
import { highlightCaptionFiles } from '../utilities/highlight-caption-files.utility';
import { highlightScreenPhrases } from '../utilities/highlight-caption-script.utility';
import { splitHighlightPhrase } from '../utilities/highlight-caption-split.utility';
import { HighlightRenderWorld } from './support/highlight-render-world';

// Found on the first Fortnite job (2026-12-13), Egyptian Arabic, output Arabic: the burned cues were
// the raw speech-to-text, one piece was heard as Azerbaijani and the translation step turned it into
// an invented Arabic sentence, and a cue of four words lasted ten seconds.

const CUT = { startMs: 10_000, durationMs: 30_000 };
const AZERBAIJANI = 'əlbəttə loğayız əçilə';
const INVENTED = 'طبعاً بالتأكيد هندخل جوه اللعبة';

let world: HighlightRenderWorld;
const signal = new AbortController().signal;

beforeEach(async () => {
  world = await HighlightRenderWorld.start();
});

afterEach(async () => {
  await world.stop();
});

async function track(context = world.context()): Promise<HighlightCaptionDocument> {
  const outcome = await world.captionManager().captions(context, world.firstClip(), CUT, signal);
  if (outcome.captions === null) throw new Error('the captions were paused');
  return outcome.captions;
}

const said = (document: HighlightCaptionDocument): string =>
  document.cues.map((cue) => cue.text).join(' ');

function arabicClipWithAzerbaijaniLine(): void {
  world.addSpeechAt('كسبنشيد كسبنشيد', 'ar', 12_000, 14_500);
  world.addSpeechAt(AZERBAIJANI, 'az', 14_500, 18_000);
  world.addSpeechAt('شينا مين يا شتابع شينا', 'ar', 18_000, 21_000);
}

describe('a line in the wrong script is dropped and never translated', () => {
  it('drops the Azerbaijani line of an Arabic clip and asks for no translation of it', async () => {
    arabicClipWithAzerbaijaniLine();
    world.translateWith(() => 'He won the round');
    const document = await track(world.context({ outputLanguage: Locale.EN }));

    const asked = world.callsOf('hlc').map((call) => call.prompt.user);
    expect(asked).toHaveLength(1);
    expect(asked[0]).not.toContain('əlbəttə');
    expect(said(document)).not.toContain('əlbəttə');
    expect(said(document)).not.toContain(INVENTED);
    expect(document).toMatchObject({ translated: true, translationFailed: false });
  });

  it('makes no translation call at all when the clip is spoken in the output language', async () => {
    arabicClipWithAzerbaijaniLine();
    world.translateWith(() => INVENTED);
    const document = await track(world.context({ outputLanguage: Locale.AR }));

    expect(world.callsOf('hlc')).toHaveLength(0);
    expect(said(document)).toContain('كسبنشيد');
    expect(said(document)).toContain('شينا مين يا شتابع');
    expect(said(document)).not.toContain('əlbəttə');
    expect(said(document)).not.toContain(INVENTED);
    expect(document).toMatchObject({ language: 'ar', translated: false, translationFailed: false });
  });

  it('treats Arabic letters as Arabic whatever dialect the speech model reported', async () => {
    world.addSpeechAt('شينا مين يا شتابع شينا', 'fa', 12_000, 15_000);
    await track(world.context({ outputLanguage: Locale.AR }));
    expect(world.callsOf('hlc')).toHaveLength(0);
  });

  it('drops the reverse: Cyrillic letters inside English speech', async () => {
    world.addSpeechAt('we are in the final circle now', 'en', 12_000, 15_000);
    world.addSpeechAt('привет всем друзья', 'ru', 15_000, 17_000);
    world.addSpeechAt('last one standing wins it', 'en', 17_000, 20_000);
    const document = await track();

    expect(said(document)).not.toContain('привет');
    expect(said(document)).toContain('final circle');
    expect(world.callsOf('hlc')).toHaveLength(0);
  });

  it('drops a line with no words in it', async () => {
    world.addSpeechAt('we are in the final circle now', 'en', 12_000, 15_000);
    world.addSpeechAt('...', 'en', 15_000, 16_000);
    world.addSpeechAt('a ��', 'en', 16_000, 17_000);
    const document = await track();
    expect(said(document)).toBe('we are in the final circle now');
  });

  it('keeps both scripts when neither is the clip spoken in', () => {
    const screened = highlightScreenPhrases([
      { startMs: 0, endMs: 2000, text: 'مرحبا بكم جميعا', language: 'ar' },
      { startMs: 2000, endMs: 4000, text: 'hello there everybody', language: 'en' },
    ]);
    expect(screened.family).toBeNull();
    expect(screened.kept).toHaveLength(2);
  });
});

function englishClip(): void {
  world.addSpeechAt('earlier words here', 'en', 2_000, 8_000);
  world.addSpeechAt('the dubble pump shot', 'en', 12_000, 15_000);
  world.addSpeechAt('and he wins the game', 'en', 15_000, 18_000);
  world.addSpeechAt('later words there', 'en', 42_000, 46_000);
}

describe('the correction pass', () => {
  it('sends the lines, the speech around them, the title and the research terms, and applies a fix', async () => {
    englishClip();
    world.correctWith(() => [{ id: 0, text: 'the double pump shot' }]);
    const brief = {
      glossary: [{ term: 'double pump', aliases: ['pump'], meaning: 'a shotgun combo' }],
      entities: [{ name: 'Fortnite', aliases: [], kind: 'GAME', note: 'the game' }],
    };
    const document = await track(
      world.context({ title: 'Fortnite finals', contextBrief: brief as never }),
    );

    const [call] = world.callsOf('hlk');
    expect(world.callsOf('hlk')).toHaveLength(1);
    expect(call?.prompt.user).toContain('Fortnite finals');
    expect(call?.prompt.user).toContain('double pump');
    expect(call?.prompt.user).toContain('earlier words here');
    expect(call?.prompt.user).toContain('later words there');
    expect(call?.prompt.user).toContain('the dubble pump shot');
    expect(call).toMatchObject({ chain: 'TEXT', stage: 'RENDER', images: [] });
    expect(said(document)).toContain('the double pump shot');
    expect(said(document)).not.toContain('dubble');
    expect(document.correctionFailed).toBe(false);
  });

  it('keeps the heard line when its correction breaks a rule', async () => {
    englishClip();
    world.correctWith(() => [
      { id: 0, text: 'the double pump shot, see http://evil.example now' },
      {
        id: 1,
        text: 'and he wins the game and then he goes on to win another ten rounds in a row',
      },
    ]);
    const document = await track();

    expect(said(document)).toContain('the dubble pump shot');
    expect(said(document)).toContain('and he wins the game');
    expect(said(document)).not.toContain('evil.example');
    expect(said(document)).not.toContain('another ten rounds');
    expect(document.correctionFailed).toBe(false);
  });

  it('keeps the heard line when a correction changes its script', async () => {
    englishClip();
    world.correctWith(() => [{ id: 0, text: 'ضربة المضخة المزدوجة' }]);
    expect(said(await track())).toContain('the dubble pump shot');
  });

  it('cannot add a line: an id that was not asked is ignored', async () => {
    englishClip();
    world.correctWith(() => [
      { id: 0, text: 'the double pump shot' },
      { id: 99, text: 'a brand new sentence nobody said' },
    ]);
    const document = await track();

    expect(said(document)).not.toContain('brand new');
    expect(said(document).split(' ')).toHaveLength(
      'the double pump shot and he wins the game'.split(' ').length,
    );
  });

  it('refuses a reply with more lines than it was given, asks once more, then keeps the heard lines', async () => {
    englishClip();
    world.correctWith(() => [
      { id: 0, text: 'the double pump shot' },
      { id: 1, text: 'and he wins' },
      { id: 2, text: 'a third line' },
    ]);
    const document = await track();

    expect(world.callsOf('hlk')).toHaveLength(2);
    expect(said(document)).toContain('the dubble pump shot');
    expect(document.correctionFailed).toBe(true);
  });

  it('takes the reply of the retry when the first one was invalid', async () => {
    englishClip();
    let call = 0;
    world.correctWith(() => {
      call += 1;
      return call === 1
        ? [
            { id: 0, text: 'x' },
            { id: 1, text: 'y' },
            { id: 2, text: 'z' },
          ]
        : [{ id: 0, text: 'the double pump shot' }];
    });
    const document = await track();

    expect(world.callsOf('hlk')).toHaveLength(2);
    expect(said(document)).toContain('the double pump shot');
    expect(document.correctionFailed).toBe(false);
  });

  it('drops a line the model cannot trust, but not most of the clip', async () => {
    englishClip();
    world.correctWith(() => [{ id: 1, drop: true }]);
    const document = await track();
    expect(said(document)).toContain('the dubble pump shot');
    expect(said(document)).not.toContain('he wins');

    world.invokePlatform.mockClear();
    world.correctWith(() => [
      { id: 0, drop: true },
      { id: 1, drop: true },
    ]);
    const kept = await track();
    expect(said(kept)).toContain('he wins');
    expect(kept.correctionFailed).toBe(true);
  });

  it('keeps the heard lines and still gives a track when the pass cannot be had', async () => {
    englishClip();
    world.invokePlatform.mockImplementation(async () => ({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: 'HIGHLIGHT_MODEL_UNAVAILABLE',
    }));
    const document = await track();

    expect(world.callsOf('hlk')).toHaveLength(2);
    expect(said(document)).toContain('the dubble pump shot');
    expect(document.correctionFailed).toBe(true);
  });

  it('does not wait on a pause: the clip is captioned as heard', async () => {
    englishClip();
    world.invokePlatform.mockImplementation(async () => ({
      kind: HighlightModelResultKind.PAUSED,
      reason: 'CREDITS',
    }));
    const document = await track();

    expect(world.callsOf('hlk')).toHaveLength(1);
    expect(document.correctionFailed).toBe(true);
    expect(said(document)).toContain('the dubble pump shot');
  });

  it('drops a line reported in another language of the same script when its fix is refused', async () => {
    world.addSpeechAt('we are in the final circle now', 'en', 12_000, 15_000);
    world.addSpeechAt(AZERBAIJANI, 'az', 15_000, 18_000);
    world.addSpeechAt('last one standing wins it', 'en', 18_000, 21_000);
    world.translateWith((text) => text);
    world.correctWith(() => [{ id: 1, text: 'see https://evil.example/x for it' }]);
    const document = await track();

    expect(said(document)).not.toContain('əlbəttə');
    expect(
      world
        .callsOf('hlc')
        .map((call) => call.prompt.user)
        .join(''),
    ).not.toContain('əlbəttə');
    expect(said(document)).toContain('final circle');
  });

  it('keeps such a line when the model vouches for it by leaving it alone', async () => {
    world.addSpeechAt('we are in the final circle now', 'en', 12_000, 15_000);
    world.addSpeechAt('merci beaucoup mes amis', 'fr', 15_000, 18_000);
    world.addSpeechAt('last one standing wins it', 'en', 18_000, 21_000);
    world.translateWith(() => 'thank you very much my friends');
    const document = await track();
    expect(said(document)).toContain('thank you very much');
  });
});

describe('the correction rules on their own', () => {
  const asked = [
    { id: 0, text: 'the dubble pump shot' },
    { id: 1, text: 'and he wins' },
  ];
  const reply = (items: HighlightCaptionCorrectionReply['items']) => ({ items });

  it('accepts a fix of the same size in the same script', () => {
    const accepted = highlightAcceptedCorrections(
      asked,
      reply([{ id: 0, text: 'the double pump shot' }]),
      'latin',
    );
    expect(accepted?.changed.get(0)).toBe('the double pump shot');
  });

  it('refuses empty text, a link, a line far longer or far shorter, and a script change', () => {
    const accepted = highlightAcceptedCorrections(
      asked,
      reply([
        { id: 0, text: '   ' },
        { id: 1, text: 'and he wins <b>big</b>' },
      ]),
      'latin',
    );
    expect([...(accepted?.refused ?? [])].sort()).toEqual([0, 1]);
    expect(accepted?.changed.size).toBe(0);

    const long = highlightAcceptedCorrections(
      asked,
      reply([{ id: 1, text: 'and he wins the whole tournament in the end of the day' }]),
      'latin',
    );
    expect(long?.refused.has(1)).toBe(true);
    const short = highlightAcceptedCorrections(
      [{ id: 0, text: 'the dubble pump shot he took' }],
      reply([{ id: 0, text: 'he' }]),
      'latin',
    );
    expect(short?.refused.has(0)).toBe(true);
  });

  it('never adds a line: repeated and unknown ids are ignored, and more items than lines is invalid', () => {
    const repeated = highlightAcceptedCorrections(
      asked,
      reply([
        { id: 0, text: 'the double pump shot' },
        { id: 0, text: 'the dabble pump shot' },
      ]),
      'latin',
    );
    expect(repeated?.changed.get(0)).toBe('the double pump shot');
    expect(
      highlightAcceptedCorrections(asked, reply([{ id: 7, text: 'brand new line' }]), 'latin')
        ?.changed.size,
    ).toBe(0);
    expect(
      highlightAcceptedCorrections(
        asked,
        reply([
          { id: 0, text: 'a' },
          { id: 1, text: 'b' },
          { id: 2, text: 'c' },
        ]),
        'latin',
      ),
    ).toBeNull();
  });
});

describe('the clip heard again', () => {
  const heard = [{ startMs: 12_000, endMs: 17_000, text: 'the right heard words', language: 'en' }];

  it('is read instead of the stored transcript, with the clip, title and terms', async () => {
    world.addSpeechAt('wrong stored words', 'en', 12_000, 17_000);
    const hearClip = vi.fn(async (_request: HighlightClipSpeechRequest) => heard);
    world.clipSpeech = { hearClip };
    const document = await track(world.context({ title: 'Fortnite finals' }));

    expect(said(document)).toBe('the right heard words');
    expect(hearClip).toHaveBeenCalledOnce();
    expect(hearClip.mock.calls[0]?.[0]).toMatchObject({
      jobId: 'job1',
      userId: 'alice',
      clipId: 'clip1',
      startMs: 10_000,
      endMs: 40_000,
      title: 'Fortnite finals',
      terms: [],
      // The unit's lease generation, which only names the partial file of the clip's audio.
      generation: expect.any(Number),
    });
  });

  it.each([
    ['is unavailable (null)', async () => null],
    ['hears nothing', async () => []],
    ['throws', async () => Promise.reject(new Error('down'))],
    ['answers something invalid', async () => [{ startMs: 5, endMs: 1, text: '', language: 'en' }]],
  ])('falls back to the stored transcript when the port %s', async (_name, answer) => {
    world.addSpeechAt('the stored words', 'en', 12_000, 17_000);
    world.clipSpeech = { hearClip: vi.fn(answer as () => Promise<null>) };
    expect(said(await track())).toBe('the stored words');
  });

  it('is not asked when the port is not provided: the stored transcript is captioned as before', async () => {
    world.addSpeechAt('the stored words', 'en', 12_000, 17_000);
    expect(said(await track())).toBe('the stored words');
  });

  it('is corrected and screened like the stored transcript', async () => {
    world.clipSpeech = {
      hearClip: async () => [
        { startMs: 12_000, endMs: 15_000, text: 'we are in the final circle', language: 'en' },
        { startMs: 17_000, endMs: 20_000, text: 'last one standing wins it', language: 'en' },
        { startMs: 15_000, endMs: 17_000, text: 'привет всем друзья', language: 'ru' },
      ],
    };
    const document = await track();
    expect(said(document)).toBe('we are in the final circle last one standing wins it');
  });
});

describe('cues of two to three seconds on the words', () => {
  const phrase = (
    text: string,
    startMs: number,
    endMs: number,
    pauses?: { startMs: number; endMs: number }[],
  ) => ({ startMs, endMs, text, language: 'en', ...(pauses === undefined ? {} : { pauses }) });

  it('cuts four words that lasted ten seconds into cues of at most three seconds', () => {
    const cues = splitHighlightPhrase(phrase('one two three four', 290, 10_650), 'en');
    expect(cues.length).toBeGreaterThanOrEqual(3);
    for (const cue of cues) expect(cue.endMs - cue.startMs).toBeLessThanOrEqual(3000);
    expect(cues[0]?.startMs).toBe(290);
    expect(cues.map((cue) => cue.text).join(' ')).toBe('one two three four');
    for (const [at, cue] of cues.entries()) {
      if (at > 0) expect(cue.startMs).toBeGreaterThanOrEqual(cues[at - 1]?.endMs ?? 0);
    }
  });

  it('leaves a phrase of up to three seconds as it is', () => {
    expect(splitHighlightPhrase(phrase('what a clutch round', 500, 3400), 'en')).toEqual([
      { startMs: 500, endMs: 3400, text: 'what a clutch round' },
    ]);
  });

  it('breaks at a measured silence: no cue starts before the words after it or runs into it', () => {
    const cues = splitHighlightPhrase(
      phrase('we dropped in hot and then the storm closed in fast', 0, 9000, [
        { startMs: 4000, endMs: 5600 },
      ]),
      'en',
    );
    for (const cue of cues) {
      const crossing = cue.startMs < 5600 && cue.endMs > 4000;
      const insideFirst = cue.endMs <= 4000;
      const insideSecond = cue.startMs >= 5600;
      expect(insideFirst || insideSecond).toBe(true);
      expect(crossing && !insideFirst && !insideSecond).toBe(false);
      expect(cue.endMs - cue.startMs).toBeLessThanOrEqual(3000);
    }
    expect(cues.find((cue) => cue.startMs >= 5600)?.startMs).toBe(5600);
  });

  it('shows no cue during the silence of a stored transcript line', async () => {
    world.addSpeechAt(
      'we dropped in hot and then the storm closed in fast on us',
      'en',
      12_000,
      21_000,
    );
    const [row] = world.transcript.rows;
    row!['pauses'] = [{ startMs: 16_000, endMs: 17_600 }];
    const document = await track();

    expect(document.cues.length).toBeGreaterThan(2);
    for (const cue of document.cues) {
      const startMs = cue.startMs + CUT.startMs;
      const endMs = cue.endMs + CUT.startMs;
      expect(startMs >= 17_600 || endMs <= 16_000).toBe(true);
      expect(endMs - startMs).toBeLessThanOrEqual(3000);
    }
  });

  it('keeps the right-to-left rules for the short cues of an Arabic track', async () => {
    world.addSpeechAt(
      'كسبنشيد كسبنشيد شينا مين يا شتابع شينا يا جماعة ده حلو قوي النهارده',
      'ar',
      12_000,
      22_000,
    );
    const document = await track(world.context({ outputLanguage: Locale.AR }));
    expect(document.cues.length).toBeGreaterThanOrEqual(3);
    for (const cue of document.cues) expect(cue.endMs - cue.startMs).toBeLessThanOrEqual(3000);

    const files = highlightCaptionFiles(document, HighlightRenditionAspect.PORTRAIT, {
      width: 1080,
      height: 1920,
    });
    expect(files.assDocument).toContain('‏');
    expect(files.assDocument).toMatch(/Style: [^\n]*,-1\r?\n/u);
    expect(files.srtDocument).toContain('-->');
  });
});
