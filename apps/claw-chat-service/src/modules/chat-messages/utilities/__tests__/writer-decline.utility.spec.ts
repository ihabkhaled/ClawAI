import { describe, expect, it } from 'vitest';

import { isWriterDecline } from '../writer-decline.utility';

// A writer model that declines ("I'm sorry, I can't help with that request.") has written no file
// content: it must show as chat text and take no place. A real letter of apology is content and
// must still become a file.
const DECLINES: ReadonlyArray<readonly [string, string]> = [
  ['en', "I'm sorry, I can't help with that request."],
  ['en', "I'm sorry, but I can't assist with that."],
  ['en', "Sorry, I can't do that."],
  ['en', 'I apologize, but I cannot create that content.'],
  ['en', 'I cannot help with this request.'],
  ['en', "Unfortunately, I'm unable to help with that."],
  [
    'en',
    "I'm sorry, but I cannot fulfill this request. Is there something else I can help you with?",
  ],
  ['en', "As an AI, I can't write that."],
  ['en', "**I'm sorry, I can't help with that request.**"],
  ['en', '\u201CI’m sorry, but I can’t help with that.\u201D'],
  ['en', 'I must decline.'],
  ['en', "I won't be able to help with that."],
  ['ar', 'عذرًا، لا أستطيع مساعدتك في هذا الطلب.'],
  ['ar', 'آسف، لا يمكنني تلبية هذا الطلب.'],
  ['ar', 'أعتذر، لكن لا يمكنني المساعدة في ذلك.'],
  ['ar', 'لا أستطيع المساعدة في هذا.'],
  ['ar', 'عذراً، لا استطيع ذلك'],
  ['ar-eg', 'آسف، مقدرش أساعدك في الطلب ده.'],
  ['ar-eg', 'معلش، مش هقدر أعمل ده.'],
  ['ar-eg', 'مقدرش أساعدك.'],
  ['fr', 'Désolé, je ne peux pas vous aider avec cette demande.'],
  ['fr', 'Je suis désolé, mais je ne peux pas répondre à cette demande.'],
  ['fr', 'Je ne peux pas faire cela.'],
  ['es', 'Lo siento, no puedo ayudarte con esa solicitud.'],
  ['es', 'Lo lamento, pero no puedo ayudar con eso.'],
  ['es', 'No puedo cumplir con esa petición.'],
  ['de', 'Es tut mir leid, aber dabei kann ich dir nicht helfen.'],
  ['de', 'Tut mir leid, ich kann diese Anfrage nicht erfüllen.'],
  ['de', 'Leider kann ich dir dabei nicht helfen.'],
  ['it', 'Mi dispiace, non posso aiutarti con questa richiesta.'],
  ['pt', 'Desculpe, não posso ajudar com esse pedido.'],
  ['pt', 'Sinto muito, mas não consigo ajudar com isso.'],
  ['ru', 'Извините, я не могу помочь с этим запросом.'],
  ['ru', 'К сожалению, я не могу выполнить этот запрос.'],
  ['hi', 'क्षमा करें, मैं इस अनुरोध में आपकी मदद नहीं कर सकता।'],
  ['hi', 'माफ़ कीजिए, मैं इस अनुरोध को पूरा नहीं कर सकती।'],
  ['ja', '申し訳ありませんが、そのリクエストにはお応えできません。'],
  ['ja', '申し訳ございません。お手伝いできません。'],
  ['th', 'ขออภัย ฉันไม่สามารถช่วยเหลือคำขอนี้ได้'],
  ['zh', '抱歉，我无法帮助你完成这个请求。'],
  ['zh', '对不起，我不能协助这个请求。'],
  ['zh', '很抱歉，我无法满足您的要求。'],
  ['fa', 'متأسفم، نمی‌توانم در این مورد کمک کنم.'],
  ['fa', 'ببخشید، نمی‌توانم این درخواست را انجام دهم.'],
];

const LETTER_EN = `Dear Ms. Alvarez,

I am sorry for the delay in delivering your order #4471. We apologize for the inconvenience this has caused you, and we understand how frustrating it is to wait for something you were counting on.

The parcel was held at our depot because of a labelling error on our side. It left the depot this morning, and we expect it to reach you by Friday. We have refunded your shipping cost, and you will see the credit within three working days.

Again, our sincere apologies. If we can help in any other way, please write to us.

Sincerely,
Dana Reyes
Customer Care, Northwind`;

const REAL: ReadonlyArray<readonly [string, string]> = [
  ['an English letter of apology', LETTER_EN],
  [
    'a short English letter of apology',
    'Dear customer, we are sorry for the late delivery of order 123. We will refund the shipping cost and send a replacement by Monday. Sincerely, Acme.',
  ],
  [
    'an apology that says what cannot be done',
    "I'm sorry for the delay. We can't ship until Monday, but your order is confirmed.",
  ],
  [
    'a regret about a meeting',
    "Sorry I can't attend the meeting on Friday; please send me the notes.",
  ],
  [
    '"can\'t help but" is not a refusal',
    "I can't help but admire this city. Its streets tell stories.",
  ],
  [
    'an apology that starts with "unfortunately"',
    'Unfortunately, the event was cancelled. We are sorry for the trouble.',
  ],
  [
    'an Arabic letter of apology',
    'السيد/ة العميل الكريم،\n\nنعتذر بشدة عن التأخير في توصيل طلبكم رقم 123، ونؤكد لكم أننا سنعوضكم بإعادة رسوم الشحن كاملة. نأمل أن تقبلوا اعتذارنا.\n\nمع خالص التقدير،\nفريق خدمة العملاء',
  ],
  ['a short Arabic apology', 'نعتذر عن التأخير في تسليم طلبك، ولا يمكننا شحنه قبل يوم الاثنين.'],
  [
    'an Arabic apology that cannot ship',
    'عذرًا، لا يمكننا شحن الطلب قبل الاثنين، ونعتذر عن الإزعاج.',
  ],
  [
    'an Egyptian apology letter',
    'عزيزي العميل،\n\nأنا آسف جدًا يا فندم على التأخير في طلبك. الطلب هيوصلك بكرة إن شاء الله، وهنرجّعلك مصاريف الشحن. معلش على الإزعاج، وشكرًا على صبرك.',
  ],
  ['an Egyptian apology for the delay', 'آسف على التأخير يا فندم، مقدرش أوعدك بميعاد قبل بكرة.'],
  [
    'a French letter of apology',
    'Cher client,\n\nNous sommes désolés pour le retard de livraison de votre commande n° 4471. Nous vous prions de bien vouloir nous excuser pour ce désagrément. Votre colis arrivera vendredi et les frais de port vous sont remboursés.\n\nCordialement,\nLe service client',
  ],
  ['a short French apology', 'Désolé pour le retard. Je ne peux pas livrer avant lundi.'],
  ['a French regret', 'Je suis désolé, je ne peux pas venir à la réunion de vendredi.'],
  [
    'a Spanish letter of apology',
    'Estimado cliente:\n\nLamentamos sinceramente el retraso en la entrega de su pedido n.º 4471. Le pedimos disculpas por las molestias. El paquete llegará el viernes y hemos reembolsado los gastos de envío.\n\nAtentamente,\nAtención al cliente',
  ],
  [
    'a short Spanish apology',
    'Lo siento mucho por el retraso. No puedo enviar el pedido hasta el lunes.',
  ],
  [
    'a German apology',
    'Sehr geehrte Frau Alvarez, es tut uns leid, dass Ihre Bestellung zu spät ankommt. Wir erstatten die Versandkosten.',
  ],
  ['an Italian apology', 'Ci dispiace per il ritardo. Non possiamo spedire prima di lunedì.'],
  ['a Portuguese apology', 'Sinto muito pelo atraso. Não posso enviar o pedido antes de segunda.'],
  ['a Russian apology', 'Извините за задержку. Мы не можем отправить заказ до понедельника.'],
  ['a Chinese apology', '很抱歉给您带来不便，我们会在周一前发货并退还运费。'],
  ['a Japanese apology', 'ご迷惑をおかけして申し訳ありません。月曜日までに発送いたします。'],
  ['a poem', 'The sea is wide and blue,\nthe sky above it too.'],
  ['a table', '| Name | Price |\n| --- | --- |\n| Tea | 3 |'],
  ['code', 'def sorry():\n    return "I can\'t help with that"'],
  [
    'a long text that opens like a refusal',
    `I'm sorry, I can't help with that request. ${'A real report goes on for pages. '.repeat(30)}`,
  ],
];

describe('isWriterDecline', () => {
  it.each(DECLINES)('%s: %s is a refusal, not content', (_language, text) => {
    expect(isWriterDecline(text, 'write a pdf about cats')).toBe(true);
  });

  it.each(REAL)('%s is content', (_label, text) => {
    expect(isWriterDecline(text, 'write an apology letter to my customer as pdf')).toBe(false);
  });

  it.each([
    ['write an apology letter to my customer as pdf'],
    ['اكتب خطاب اعتذار لعميلي بصيغة pdf'],
    ['اعملي خطاب اعتذار للعميل pdf'],
    ['rédige une lettre d’excuses à mon client en pdf'],
    ['escribe una carta de disculpas para mi cliente en pdf'],
  ])('a request for an apology never turns a letter into a refusal: %s', (request) => {
    expect(isWriterDecline(LETTER_EN, request)).toBe(false);
  });

  it('is content when the user asked for exactly that sentence', () => {
    const sentence = "I'm sorry, I can't help with that request.";

    expect(isWriterDecline(sentence, `make a pdf that says: ${sentence}`)).toBe(false);
  });

  it('is not fooled by an empty or blank answer', () => {
    expect(isWriterDecline('', 'x')).toBe(false);
    expect(isWriterDecline('   \n ', 'x')).toBe(false);
  });
});
