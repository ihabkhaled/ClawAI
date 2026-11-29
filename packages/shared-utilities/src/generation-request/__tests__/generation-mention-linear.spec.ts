import {
  MENTION_GENERATION_VERB,
  MENTION_HARD_HANDOVER,
  MENTION_OPENERS,
} from '../generation-mention.constants';
import { requestSentences } from '../generation-mention.utility';
import { generationRequestText } from '../generation-request.utility';
import { stripRequestPrefix } from '../request-prefix.utility';
import { writingHandovers } from '../writing-handover.utility';

// 2026-11-29 slow-regex work: the patterns these replace, kept here only to prove the new code
// gives the same answers. Small generated inputs keep the old patterns fast.
const OLD_HANDOVER = String.raw`(?:[,;]\s*|\s+)(?:and\s+then|then|and\s+also|and|also|plus|et\s+puis|puis|et|y\s+luego|luego|und\s+dann|dann|und|ثم|و)\s+`;
const OLD_REQUEST_PREFIX = String.raw`^(?:(?:hi|hello|hey|ok|okay|so|now|then|and|please|kindly|just|go\s+ahead\s+and|can\s+you|could\s+you|would\s+you|will\s+you|i\s+want\s+you\s+to|i\s+need\s+you\s+to|i(?:'d|\s+would)\s+like\s+you\s+to|salut|bonjour|s'il\s+te\s+plaît|s'il\s+vous\s+plaît|peux-tu|pouvez-vous|hola|por\s+favor|puedes|hallo|bitte|kannst\s+du|könntest\s+du|مرحبا|من\s+فضلك|لو\s+سمحت|ممكن|هل\s+يمكنك)[\s,:-]+)+`;
const OLD_OPENERS: ReadonlyArray<readonly [number, string]> = [
  [
    0,
    String.raw`^(?:ok(?:ay)?[\s,]+)?(?:and\s+)?(?:say\s+|mention\s+|tell\s+them\s+)?(?:also|plus|additionally|in addition|moreover|furthermore)(?![\p{L}\p{N}])`,
  ],
  [
    1,
    String.raw`^(?:here(?:'s| is| are)\s+)?(?:some\s+)?(?:more|additional|extra|further|supplementary|background)\s+(?:context|info|information|details|notes|points|instructions|input)(?![\p{L}\p{N}])`,
  ],
  [7, String.raw`^(?:et\s+)?(?:aussi|également|en plus|de plus|par ailleurs)(?![\p{L}\p{N}])`],
  [
    8,
    String.raw`^(?:contexte(?:\s+supplémentaire)?|informations?\s+supplémentaires?|pour\s+info|au\s+fait)\s*[:\-—]?`,
  ],
  [10, String.raw`^(?:y\s+)?(?:también|además|por\s+cierto)(?![\p{L}\p{N}])`],
  [11, String.raw`^(?:contexto(?:\s+adicional)?|información\s+adicional|nota)\s*[:\-—]`],
  [13, String.raw`^(?:und\s+)?(?:außerdem|zusätzlich|übrigens|ebenfalls|auch)(?![\p{L}\p{N}])`],
];
const OLD_HARD_HANDOVER = String.raw`^(?:;|,\s*(?:and\s+)?then|\s+then|\s+and\s+then|,\s*(?:puis|luego|dann|ثم))`;
const OLD_VERB_SOURCE = String.raw`(?<![\p{L}\p{N}])(?:creat|generat|produc|mak(?:e|es|ing)\b|draw|design|render|build|compos|prepar|export|convert|cré|crée|génèr|génér|produi|dessin|fais|faire|rédig|cre(?:a|ar|e|es|ando)\b|gener|hac(?:er|e|es)\b|dibuj|diseñ|elabor|erstell|generier|zeichn|erzeug|mach(?:e|en|st)\b|entwirf|entwerf|crea(?:re|)\b|genera(?:re|)\b|disegn|cria(?:r|)\b|gera(?:r|)\b|desenh)|(?:إنشاء|انشاء|أنشئ|انشئ|اصنع|صنع|ولد|توليد|ارسم|صمم|اعمل|عمل|أنشيء|بساز|ایجاد|تولید|созда|сгенерир|нарису|сделай|创建|生成|制作|制作|作成|作って|描いて|बनाओ|बनाएं|तैयार|สร้าง)`;

/** A small seeded generator, so every run checks the same inputs. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function generate(tokens: readonly string[], count: number, maxTokens: number, seed: number) {
  const random = seeded(seed);
  return Array.from({ length: count }, () => {
    const length = Math.floor(random() * maxTokens);
    return Array.from({ length }, () => tokens[Math.floor(random() * tokens.length)] ?? '').join(
      '',
    );
  });
}

const SPACES = [' ', '  ', '\t', '\n', ' ', '　', ' ', '﻿', '᠎'];

describe('writingHandovers matches the old handover pattern', () => {
  const tokens = [
    ...SPACES,
    ...SPACES,
    ',',
    ';',
    'and',
    'then',
    'also',
    'plus',
    'et',
    'puis',
    'y',
    'luego',
    'und',
    'dann',
    'ثم',
    'و',
    'an',
    'thenx',
    'draw',
    'x',
    '.',
  ];

  it.each([
    ['plain', 1],
    ['dense', 2],
    ['long', 3],
  ])('same matches on 4,000 generated %s sentences', (_name, seed) => {
    const old = new RegExp(OLD_HANDOVER, 'gu');
    for (const text of generate(tokens, 4_000, 4 + seed * 8, seed)) {
      const expected = [...text.matchAll(old)].map((match) => ({
        index: match.index,
        text: match[0],
      }));
      expect(writingHandovers(text)).toStrictEqual(expected);
    }
  });

  it('keeps the order and the boundaries of hand-picked cases', () => {
    expect(writingHandovers('write a post, and then draw a cat')).toStrictEqual([
      { index: 12, text: ', and then ' },
    ]);
    expect(writingHandovers('a and and and b').map((match) => match.index)).toStrictEqual([1, 9]);
    expect(writingHandovers('andrew and')).toStrictEqual([]);
    expect(writingHandovers('اكتب منشورا ثم ارسم قطة')).toStrictEqual([
      { index: 11, text: ' ثم ' },
    ]);
  });
});

describe('stripRequestPrefix matches the old repeated prefix pattern', () => {
  const tokens = [
    'hi',
    'hello',
    'please',
    'can',
    'you',
    'go',
    'ahead',
    'i',
    'want',
    'to',
    "i'd",
    'would',
    'like',
    "s'il",
    'te',
    'plaît',
    'por',
    'favor',
    'kannst',
    'du',
    'من',
    'فضلك',
    'draw',
    'x',
    ' ',
    ' ',
    ',',
    ':',
    '-',
    '\t',
  ];

  it('same text on 6,000 generated requests', () => {
    const old = new RegExp(OLD_REQUEST_PREFIX, 'u');
    for (const text of generate(tokens, 6_000, 14, 7)) {
      expect(stripRequestPrefix(text)).toBe(text.replace(old, ''));
    }
  });

  it('removes greetings one after another', () => {
    expect(stripRequestPrefix('hi, please can you draw a cat')).toBe('draw a cat');
    expect(stripRequestPrefix('please')).toBe('please');
    expect(stripRequestPrefix('من فضلك ارسم قطة')).toBe('ارسم قطة');
  });
});

describe('the rewritten openers and hard handover match the old patterns', () => {
  const tokens = [
    'ok',
    'okay',
    'and',
    'say',
    'mention',
    'tell',
    'them',
    'also',
    'here',
    "'s",
    ' is',
    'some',
    'more',
    'context',
    'et',
    'aussi',
    'contexte',
    'supplémentaire',
    'informations',
    'y',
    'también',
    'contexto',
    'adicional',
    'und',
    'auch',
    'then',
    'puis',
    'ثم',
    ' ',
    ' ',
    '\t',
    ',',
    ';',
    ':',
    '-',
    'x',
  ];
  const inputs = generate(tokens, 3_000, 10, 11);

  it.each(OLD_OPENERS)('opener %i', (index, source) => {
    const old = new RegExp(source, 'u');
    const current = MENTION_OPENERS[index];
    expect(current).toBeDefined();
    for (const text of inputs) {
      expect(current?.exec(text)?.[0] ?? null).toBe(old.exec(text)?.[0] ?? null);
    }
  });

  it('hard handover', () => {
    const old = new RegExp(OLD_HARD_HANDOVER, 'u');
    for (const text of inputs) {
      expect(MENTION_HARD_HANDOVER.exec(text)?.[0] ?? null).toBe(old.exec(text)?.[0] ?? null);
    }
  });

  it('the generation verb pattern is the same pattern', () => {
    expect(MENTION_GENERATION_VERB.source).toBe(new RegExp(OLD_VERB_SOURCE, 'gu').source);
    expect(MENTION_GENERATION_VERB.flags).toBe('gu');
  });
});

describe('hostile input finishes in time', () => {
  // The old handover pattern took 13 to 18 s on this 200,000-character sentence (measured 2026-11-29):
  // every space re-read the whole run of spaces after it.
  const hostile = `write a post${' '.repeat(200_000)}x`;

  it('requestSentences reads a 200,000-character run of spaces in under 500 ms', () => {
    const started = performance.now();
    const sentences = requestSentences(hostile);
    expect(performance.now() - started).toBeLessThan(500);
    expect(sentences).toStrictEqual([]);
  });

  it('generationRequestText on the same message stays under 500 ms', () => {
    const started = performance.now();
    generationRequestText(hostile);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('a writing sentence with many handovers at the caller cap stays fast', () => {
    const sentence = `write a post${' and x'.repeat(247)}`;
    expect(sentence.length).toBeLessThan(1_500);
    const started = performance.now();
    expect(requestSentences(sentence)).toStrictEqual([]);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
