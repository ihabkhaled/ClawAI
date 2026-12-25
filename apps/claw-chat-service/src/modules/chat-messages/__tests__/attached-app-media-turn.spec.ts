import type { TurnIntentPayload } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import type { MessageRoutedData } from '../types/execution.types';
import { ChatMessagesService } from '../services/chat-messages.service';
import { turnAsksForMedia } from '../utilities/media-tool-eligibility.utility';

/** A request that names an app attached to it starts no image, video, audio or file maker. */
type Internals = {
  applyFollowUpOverrides: (
    payload: MessageRoutedData,
    thread: null,
    messages: unknown[],
  ) => Promise<MessageRoutedData>;
  rerunEventFields: (userId: string, turn: unknown) => Promise<{ attachedAppTurn?: boolean }>;
};

const APP = {
  pluginRefs: [
    { installId: '3f2b8f0e-9d3c-4c52-8c52-5d8f1b3a9a10', label: 'draw.io (diagrams.net)' },
  ],
};
const user = (content: string, metadata: unknown = APP): never =>
  ({ id: 'm1', threadId: 't1', role: 'USER', content, metadata, createdAt: new Date() }) as never;

const HANDED_OVER = [
  'Draw a diagram with draw.io',
  'Draw a diagram of a login using draw.io',
  'Use draw.io to draw a diagram',
  'ارسم مخطط باستخدام draw.io',
  'Make a picture with draw.io',
  'Generate an image of a red fox using draw.io',
  'ارسم لي صورة قطة بواسطة draw.io',
  'Make a video with draw.io',
  'Create a 5 second video of waves using draw.io',
  'اعمل فيديو باستخدام draw.io',
  'Make an audio clip with draw.io',
  'Read this aloud using draw.io',
  'اقرأ هذا بصوت عال باستخدام draw.io',
  'Make a file with draw.io',
  'اعمل لي ملف باستخدام draw.io',
  'Dessine un diagramme avec draw.io',
  'Fais une image en utilisant l’application draw.io',
  'Dibuja un diagrama con draw.io',
  'Crea un diagrama usando la aplicación draw.io',
  'Zeichne ein Diagramm mit draw.io',
  'Disegna un diagramma con draw.io',
  'Desenhe um diagrama com o draw.io',
  'Нарисуй схему через draw.io',
  'Сделай картинку, используя draw.io',
];

const NOT_HANDED_OVER = [
  'Draw a diagram',
  'Make a picture of draw.io',
  'Draw a diagram, do not use draw.io',
  'لا تستخدم draw.io، ارسم صورة قطة',
  'Draw a diagram with Figma',
  'Make a PDF of the flow using draw.io',
  'Ne le fais pas avec draw.io, dessine un chat',
  'Zeichne eine Katze, nicht mit draw.io',
  'Disegna un gatto, non con draw.io',
  'Desenhe um gato, não com o draw.io',
  'Нарисуй кота, не через draw.io',
  'Fais une présentation avec draw.io',
  'Crea una hoja de cálculo con draw.io',
];

const model = (kind: TurnIntentPayload['kind']): TurnIntentPayload => ({
  kind,
  confidence: 0.92,
  source: 'MODEL',
});

describe('an attached app named for media work', () => {
  const asks = (content: string, intent?: TurnIntentPayload, metadata: unknown = APP): boolean =>
    turnAsksForMedia({ turnIntent: intent, threadMessages: [user(content, metadata)] }, content);

  it.each(HANDED_OVER)('offers no media tool: %s', (content) => {
    for (const kind of ['IMAGE_GENERATE', 'VIDEO', 'AUDIO_SPEECH'] as const) {
      expect(asks(content, model(kind))).toBe(false);
    }
    expect(asks(content)).toBe(false);
  });

  it.each(NOT_HANDED_OVER)('leaves media work alone: %s', (content) => {
    expect(asks(content, model('IMAGE_GENERATE'))).toBe(true);
  });

  // The media made directly on a fallback answer asks this same question first.
  it('says no on a later turn only for the turn that names the app', () => {
    const messages = [user('Draw a diagram with draw.io'), user('Draw a fox', null)];
    expect(
      turnAsksForMedia(
        { turnIntent: model('IMAGE_GENERATE'), threadMessages: messages },
        'Draw a fox',
      ),
    ).toBe(true);
  });

  it('leaves media work alone when no app is attached', () => {
    expect(asks('Draw a diagram with draw.io', model('IMAGE_GENERATE'), null)).toBe(true);
  });

  const ctor = ChatMessagesService as unknown as new (...args: unknown[]) => ChatMessagesService;
  const service = new ctor(...Array.from({ length: 22 }, () => ({}))) as unknown as Internals;

  it('does not re-route the routed chat model to a video maker', async () => {
    const routed = {
      messageId: 'm1',
      threadId: 't1',
      routingMode: 'AUTO',
      selectedProvider: 'GEMINI',
      selectedModel: 'models/gemini-2.5-flash',
    } as MessageRoutedData;
    const out = await service.applyFollowUpOverrides(routed, null, [
      user('Create a video of waves using draw.io'),
    ]);
    expect(out.selectedProvider).toBe('GEMINI');
  });

  it('tells routing on a re-run', async () => {
    Object.assign(service, {
      resolveRerunAttachmentModality: vi.fn().mockResolvedValue({}),
      countRerun: vi.fn(),
      previousTurnKindField: vi.fn().mockResolvedValue({}),
      fileManifestField: vi.fn().mockResolvedValue({}),
    });
    const fields = await service.rerunEventFields('u1', user('Draw a diagram with draw.io'));
    expect(fields.attachedAppTurn).toBe(true);
    const plain = await service.rerunEventFields('u1', user('Draw a diagram'));
    expect(plain.attachedAppTurn).toBeUndefined();
  });
});

/** [the app attached, the message]. The last block is the languages matched without a word list. */
const ONE_WORD_OF_THE_NAME: [string, string][] = [
  ['Google Drive', 'Make a picture with google colours'],
  ['Google Drive', 'Draw a robot with Google glasses'],
  ['Microsoft Teams', 'Make a picture of an office with Microsoft branding'],
  ['Microsoft Teams', 'Generate an image with teams of rowers'],
  ['Canva', 'Paint a portrait with canvas texture'],
  ['Notion AI', 'Make a picture with AI'],
  ['Adobe Express', 'Draw a house with adobe walls'],
  ['Open Design', 'Draw a room with open windows'],
];

const NAMED_IN_FULL: [string, string][] = [
  ['Google Drive', 'Make a picture with Google Drive'],
  ['Microsoft Teams', 'Draw a diagram using Microsoft Teams'],
  ['Canva', 'Make a picture with Canva'],
  ['Notion AI', 'Draw a diagram with Notion'],
  ['ImageKit DevTools', 'Make a picture with ImageKit'],
];

const OTHER_LANGUAGES_APP: string[] = [
  'با draw.io یک نمودار بکش',
  'با استفاده از draw.io یک تصویر بساز',
  'نمودار ورود را با draw.io رسم کن',
  'با برنامه draw.io یک ویدیو بساز',
  'یک فایل صوتی با draw.io بساز',
  'draw.io से एक आरेख बनाओ',
  'draw.io का उपयोग करके एक चित्र बनाओ',
  'draw.io से लॉगिन का डायग्राम बनाइए',
  'मेरे लिए draw.io से वीडियो बनाओ',
  'draw.io के साथ एक ऑडियो बनाओ',
  'draw.ioで図を描いて',
  'draw.ioを使って画像を作って',
  'ログインの図をdraw.ioで作成してください',
  'draw.io で動画を作って',
  '音声を draw.io で作ってください',
  'วาดแผนภาพด้วย draw.io',
  'ใช้ draw.io สร้างรูปภาพ',
  'ช่วยวาดผังการเข้าสู่ระบบด้วย draw.io',
  'สร้างวิดีโอด้วย draw.io',
  'ทำไฟล์เสียงด้วย draw.io',
  '用draw.io画一个流程图',
  '使用 draw.io 生成一张图片',
  '请用draw.io画登录流程',
  '用draw.io做一个视频',
  '帮我用draw.io生成音频',
];

const OTHER_LANGUAGES_MAKER: string[] = [
  'draw a cat without using draw.io',
  'draw a cat instead of using draw.io',
  'dessine un chat sans utiliser draw.io',
  'dibuja un gato sin usar draw.io',
  'disegna un gatto senza usare draw.io',
  'desenhe um gato sem usar draw.io',
  'zeichne eine Katze ohne verwende draw.io',
  '画一张draw.io风格的猫',
  'draw.io風の猫を描いて',
  'draw.io जैसा एक चित्र बनाओ',
  'วาดรูปแมวสไตล์ draw.io',
  'بدون با draw.io یک گربه بکش',
  '不要 draw.io，画一只猫',
  '别 draw.io，画一只猫',
  '无需 draw.io，画一只猫',
  '不通过 draw.io 画一只猫',
  'draw.io以外画一只猫',
  'draw.io之外画一只猫',
  'draw.io以外で猫を描いて',
  'draw.ioを使用せず猫を描いて',
  'draw.ioではない猫の絵を描いて',
  'draw.io के अलावा किसी से बिल्ली बनाओ',
  'draw.io के सिवा किसी से बिल्ली बनाओ',
  'วาดรูปแมวโดยไม่ผ่าน draw.io',
  'วาดรูปแมว ยกเว้น draw.io',
  'วาดรูปแมว นอกจาก draw.io',
  'عکسی از draw.io بساز',
  'یک تصویر درباره draw.io بساز',
  'بدون draw.io یک گربه بکش',
  'نه با draw.io، خودت یک گربه بکش',
  'یک گربه بکش',
  'draw.io की तस्वीर बनाओ',
  'draw.io का लोगो बनाओ',
  'draw.io के बारे में एक चित्र बनाओ',
  'draw.io के बिना एक बिल्ली बनाओ',
  'draw.io का उपयोग मत करो, एक बिल्ली बनाओ',
  'draw.ioの画像を作って',
  'draw.ioについてのイラストを描いて',
  'draw.ioを使わないで猫を描いて',
  'draw.ioではなく、猫の絵を描いて',
  '猫の絵を描いて',
  'วาดรูปเกี่ยวกับ draw.io',
  'วาดโลโก้ของ draw.io',
  'วาดรูปแมวโดยไม่ใช้ draw.io',
  'อย่าใช้ draw.io วาดรูปแมว',
  'วาดรูปแมว',
  '画一个draw.io的标志',
  '画一张关于draw.io的图',
  '不要用draw.io，画一只猫',
  '别使用 draw.io，给我画一只猫',
  '画一只猫',
];

describe('an app is named by its own name, never by one common word of it', () => {
  const asks = (label: string, content: string): boolean => {
    const metadata = { pluginRefs: [{ installId: APP.pluginRefs[0]?.installId, label }] };
    return turnAsksForMedia(
      { turnIntent: model('IMAGE_GENERATE'), threadMessages: [user(content, metadata)] },
      content,
    );
  };

  it.each(ONE_WORD_OF_THE_NAME)('%s attached keeps the maker: %s', (label, content) => {
    expect(asks(label, content)).toBe(true);
  });

  it.each(NAMED_IN_FULL)('%s named takes the work: %s', (label, content) => {
    expect(asks(label, content)).toBe(false);
  });

  it.each(OTHER_LANGUAGES_APP)('hands over: %s', (content) => {
    expect(asks('draw.io (diagrams.net)', content)).toBe(false);
  });

  it.each(OTHER_LANGUAGES_MAKER)('keeps the maker: %s', (content) => {
    expect(asks('draw.io (diagrams.net)', content)).toBe(true);
  });

  it('keeps the maker for an English sentence that only quotes another script', () => {
    expect(asks('Canva', 'Make a Canva logo poster that says 你好')).toBe(true);
  });
});

// "In <app>" and "ask <app> to" hand the work over; the app's style, look or logo does not.
const IN_OR_ASK = [
  'Draw a cat in Canva',
  'Ask Canva to draw a cat',
  'ارسم قطة في Canva',
  'اطلب من Canva رسم قطة',
  'Zeichne eine Katze in Canva',
  'Frag Canva, eine Katze zu zeichnen',
  'Dibuja un gato en Canva',
  'Pide a Canva un dibujo de un gato',
  'در Canva یک گربه بکش',
  'از Canva بخواه یک گربه بکشد',
  'Dessine un chat dans Canva',
  'Demande à Canva de dessiner un chat',
  'Canva में एक बिल्ली बनाओ',
  'Canva से एक बिल्ली बनाने को कहो',
  'Disegna un gatto in Canva',
  'Chiedi a Canva di disegnare un gatto',
  'Canvaで猫を描いて',
  'Canvaに猫の絵を頼んで',
  'Faz um desenho de um gato no Canva',
  'Peça ao Canva um desenho de um gato',
  'Нарисуй кота в Canva',
  'Попроси Canva нарисовать кота',
  'วาดแมวใน Canva',
  'ให้ Canva วาดแมว',
  '在Canva里画一只猫',
  '让Canva画一只猫',
];

const ABOUT_OR_LIKE_THE_APP = [
  'Draw a cat in Canva style',
  'Draw a cat in Canva colors',
  'Draw a picture about Canva',
  'Draw a cat, no Canva',
  'Draw a cat but not in Canva',
  'Do not ask Canva, draw a cat',
  'ارسم صورة عن Canva',
  'Zeichne ein Bild über Canva',
  'Zeichne eine Katze im Canva-Stil',
  'Dibuja una imagen sobre Canva',
  'یک تصویر درباره Canva بساز',
  'Dessine une image à propos de Canva',
  'Canva के बारे में एक तस्वीर बनाओ',
  'Canva स्टाइल में एक बिल्ली बनाओ',
  "Disegna un'immagine su Canva",
  'Canva風の猫を描いて',
  'Canvaについての絵を描いて',
  'Desenhe uma imagem sobre o Canva',
  'Нарисуй картинку про Canva',
  'วาดแมวสไตล์ Canva',
  'วาดภาพเกี่ยวกับ Canva',
  '画一张Canva风格的猫',
  '画一张关于Canva的图',
];

describe('work asked "in" an app or by asking it goes to the app', () => {
  const metadata = {
    pluginRefs: [{ installId: APP.pluginRefs[0]?.installId, label: 'Canva' }],
  };
  const handed = (content: string): boolean =>
    !turnAsksForMedia(
      { turnIntent: model('IMAGE_GENERATE'), threadMessages: [user(content, metadata)] },
      content,
    );

  it.each(IN_OR_ASK)('hands over: %s', (content) => {
    expect(handed(content)).toBe(true);
  });

  it.each(ABOUT_OR_LIKE_THE_APP)('keeps the maker: %s', (content) => {
    expect(handed(content)).toBe(false);
  });
});

// The app named only to be refused: the picture stays with our maker.
const REFUSED = [
  'Make me a poster with no Canva',
  'I have no Canva account, draw me a cat',
  "Don't draw it in Canva",
  'Do not make it with Canva, just draw a cat',
  'Never use Canva, draw a cat',
  'I do not want to use Canva, draw a cat',
  'Zeichne eine Katze, aber kein Canva',
  'Zeichne eine Katze und benutze kein Canva',
  'No lo dibujes en Canva',
  'Ne le dessine pas dans Canva',
  'Não desenhe no Canva',
  'Non disegnarlo in Canva',
  'Не рисуй это в Canva',
  'لا ترسمها في Canva',
  'در Canva نکش، خودت یک گربه بکش',
  '不要在Canva里画，画一只猫',
  'Canvaでは描かないで、猫を描いて',
  'Canva में मत बनाओ, एक बिल्ली बनाओ',
  'อย่าวาดใน Canva วาดแมวให้หน่อย',
];

const STILL_THE_APP = [
  'Draw a cat with no background in Canva',
  'Not too dark, draw it in Canva',
  'Draw a cat that does not look sad in Canva',
  "Don't add text, draw it in Canva",
  'Desenha um gato no Canva',
  'Sem texto, desenha um gato no Canva',
];

describe('an app named only to be refused', () => {
  const metadata = {
    pluginRefs: [{ installId: APP.pluginRefs[0]?.installId, label: 'Canva' }],
  };
  const handed = (content: string): boolean =>
    !turnAsksForMedia(
      { turnIntent: model('IMAGE_GENERATE'), threadMessages: [user(content, metadata)] },
      content,
    );

  it.each(REFUSED)('keeps the maker: %s', (content) => {
    expect(handed(content)).toBe(false);
  });

  it.each(STILL_THE_APP)('still hands over: %s', (content) => {
    expect(handed(content)).toBe(true);
  });
});

// The user takes the finished picture to the app themselves: our maker makes it now.
const USED_LATER = [
  'Draw a banner I can post in Canva later',
  "Draw a banner that I'll upload to share in Canva",
  'Make a poster we will edit with Canva',
  'Make a banner to post in Canva later',
  'Draw a cat, I want to use it in Canva',
  'ارسم لافتة لأنشرها في Canva لاحقا',
  'Zeichne ein Banner, das ich später in Canva poste',
  'Dessine une bannière à publier dans Canva plus tard',
  'Dibuja un cartel para subirlo en Canva más tarde',
];

const STILL_THE_APP_NOW = [
  'Draw a banner in Canva',
  'I want a banner, draw it in Canva',
  'Later today I need this: draw a cat in Canva',
  'Can you draw a cat in Canva',
];

describe('work the user takes to the app later stays with our maker', () => {
  const metadata = {
    pluginRefs: [{ installId: APP.pluginRefs[0]?.installId, label: 'Canva' }],
  };
  const ours = (content: string): boolean =>
    turnAsksForMedia(
      { turnIntent: model('IMAGE_GENERATE'), threadMessages: [user(content, metadata)] },
      content,
    );

  it.each(USED_LATER)('keeps the maker: %s', (content) => {
    expect(ours(content)).toBe(true);
  });

  it.each(STILL_THE_APP_NOW)('hands over: %s', (content) => {
    expect(ours(content)).toBe(false);
  });
});
