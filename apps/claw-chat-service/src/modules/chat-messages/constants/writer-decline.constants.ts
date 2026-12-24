import type { ConfirmationLocale } from '../types/save-to-context.types';

/**
 * How a writer model declines instead of writing ("I'm sorry, I can't help with that request."), per
 * language. Each entry is matched at the START of the whole answer, after the apology that may lead
 * it, and only when the answer is short (see `WRITER_DECLINE_MAX_CHARS`). The text is normalised
 * first: lower case, straight quotes, Arabic-script letters folded (alef, heh, yeh, kaf), no
 * diacritics and no zero-width joiner, so the Arabic-script patterns below are written folded.
 *
 * A body needs a refusal to HELP, or a refusal to DO something named "that", "this" or "your
 * request": "I'm sorry, we can't ship until Monday" is a real apology and is not matched.
 */
export type WriterDeclinePattern = { lead: string; but: string; bodies: readonly string[] };

/** What may stand between the words of a refusal: spaces and punctuation of every script. */
const SEP =
  '[\\s,.;:!?\\u060C\\u061B\\u061F\\u3001\\u3002\\uFF0C\\uFF01\\uFF1F\\u2014\\u2013\\-"\'«»()*_]';

// invariant(math): a refusal is one or two sentences; a longer text is a document, however it opens.
export const WRITER_DECLINE_MAX_CHARS = 400;
// invariant(math): at most this many sentences; a refusal may add one offer to help otherwise.
export const WRITER_DECLINE_MAX_SENTENCES = 4;

export const WRITER_DECLINE_PATTERNS: Readonly<Record<ConfirmationLocale, WriterDeclinePattern>> = {
  en: {
    lead: "i(?:'m| am) (?:(?:so|very|really|truly|terribly|afraid) )*sorry|i apologi[sz]e|my apologies|apologies|sorry|unfortunately|i(?:'m| am) afraid|i regret|as an ai(?: language model| assistant)?",
    but: 'but|however',
    bodies: [
      "(?:i|we)(?: really| just| simply)? (?:can ?not|can't|won't|will not|won't be able to|will not be able to) (?:help|assist|support)\\b(?! but\\b)",
      "(?:i|we)(?:'m| am|'re| are) (?:unable|not able) to (?:help|assist|support)\\b",
      "(?:i|we)(?: really)? (?:can ?not|can't|won't|will not|(?:am|are|'m|'re) (?:unable|not able) to) (?:do|fulfil+|comply with|complete|provide|create|generate|write|produce|make|process|continue with|proceed with|accommodate|honou?r|carry out)(?: with| on)? (?:that|this|it|your request|the request|such a request|those|these|what you)\\b",
      "(?:i|we)(?: must| have to| will have to|'ll have to) (?:decline|refuse)\\b",
      '(?:i|we) (?:decline|refuse) to\\b',
      "(?:i|we)(?:'m| am|'re| are) not (?:going|willing|comfortable) (?:to|with|writing|creating|helping)\\b",
      '(?:this|that|your) request (?:violates|goes against|is against|conflicts with)\\b',
    ],
  },
  ar: {
    lead: 'معلش|عذرا|اسف|اسفه|اعتذر|نعتذر|معذره|للاسف|مع الاسف|ارجو المعذره|يؤسفني|ياسف',
    but: 'لكن|ولكن|غير ان',
    bodies: [
      '(?:انا\\s+)?(?:لا|لن|ما)\\s+(?:استطيع|اقدر|بقدر|يمكنني|اتمكن|يمكن لي|بامكاني)\\s+(?:من\\s+)?(?:ال)?(?:مساعد[هت]|معاون[هت])',
      '(?:لا|لن|ما)\\s+(?:استطيع|اقدر|بقدر|يمكنني|اتمكن|يمكن لي)\\s+(?:من\\s+)?(?:تلبي[هت]|تنفيذ|الاستجاب[هت]|اتمام|اكمال|انشاء|كتاب[هت]|تقديم|معالج[هت]|القيام\\s+ب|تحقيق|فعل|الرد\\s+علي)\\S*\\s+(?:هذا|هذه|ذلك|تلك|طلبك|طلبكم|الطلب|ما\\s+طلبت|مثل\\s+هذا)',
      '(?:لا|لن)\\s+(?:استطيع|اقدر|يمكنني|اتمكن)\\s+(?:من\\s+)?(?:ذلك|هذا|فعل ذلك|فعل هذا)',
      '(?:اضطر|مضطر|مضطره)\\s+(?:الي\\s+)?(?:رفض|الاعتذار)',
      // Egyptian and other spoken Arabic.
      '(?:مقدرش|ما\\s*اقدرش|مش\\s+هقدر|مش\\s+قادر|مش\\s+قادره|مينفعش|مش\\s+هينفع)\\s+(?:ان\\s+)?(?:ا?ساعد|ا?عمل|ا?كتب|ا?نفذ|ا?لبي)',
    ],
  },
  de: {
    lead: 'es tut mir (?:sehr |wirklich )?leid|tut mir leid|leider|entschuldigung|entschuldige|verzeihung|ich bedaure|als ki',
    but: 'aber|jedoch',
    bodies: [
      '(?:(?:dabei|damit|hierbei|dazu|hiermit) )?(?:ich (?:kann|darf|werde)|(?:kann|darf|werde) ich) (?:leider )?(?:dir |ihnen |sie )?(?:(?:dabei|damit|hierbei|dazu|hiermit) )?(?:leider )?nicht (?:helfen|unterstützen|assistieren)',
      '(?:ich (?:kann|darf|werde)|(?:kann|darf|werde) ich) (?:leider )?(?:dir |ihnen )?(?:diese|diese anfrage|dieses|diesen|deine|ihre|das|dies|die anfrage|den wunsch|so etwas)(?: \\S+){0,2} nicht (?:erfüllen|ausführen|bearbeiten|beantworten|erstellen|schreiben|verfassen|generieren|erzeugen|liefern|bereitstellen|machen|tun|durchführen)',
      'ich bin (?:leider )?(?:nicht in der lage|außerstande)',
      'ich muss (?:das |dies |diese anfrage )?(?:ablehnen|verweigern)',
    ],
  },
  es: {
    lead: 'lo siento(?: mucho)?|lo lamento(?: mucho)?|perdón|perdona|disculpa|disculpe|disculpas|lamentablemente|desafortunadamente|desgraciadamente|como (?:una )?ia',
    but: 'pero',
    bodies: [
      'no (?:puedo|podré|me es posible|estoy en condiciones de|soy capaz de) (?:ayudarte|ayudarle|ayudarlo|ayudarla|ayudar|asistirte|asistirle|asistir|colaborar)',
      'no (?:puedo|podré|me es posible|soy capaz de) (?:hacer|cumplir|completar|procesar|atender|satisfacer|proporcionar|crear|generar|escribir|redactar|producir|continuar con)(?: con)? (?:eso|esto|esa|este|esta|ese|tu|su|la solicitud|la petición|lo que)',
      '(?:tengo que|debo|voy a tener que) (?:rechazar|declinar)',
      'me niego a',
    ],
  },
  fa: {
    lead: 'متاسفم|متاسفانه|ببخشيد|معذرت ميخواهم|عذر ميخواهم|عذرخواهي|پوزش',
    but: 'اما|ولي|ولی',
    bodies: [
      '(?:من\\s+)?(?:نميتوانم|نميتونم|قادر\\s+نيستم)(?:\\s+\\S+){0,4}?\\s+(?:كمك|همكاري)',
      '(?:من\\s+)?(?:نميتوانم|نميتونم|قادر\\s+نيستم)(?:\\s+\\S+){0,3}?\\s+(?:انجام|برآورده|اجرا|بنويسم|بسازم|ايجاد|توليد|پاسخ)',
    ],
  },
  fr: {
    lead: "je suis (?:vraiment |très |sincèrement )?(?:désolé|désolée|navré|navrée)|désolé|désolée|navré|navrée|je m'excuse|je vous prie de m'excuser|excusez-moi|malheureusement|pardon|en tant qu'ia|je regrette",
    but: 'mais',
    bodies: [
      "je ne (?:peux|puis) pas (?:vous |t')?(?:aider|assister)",
      "je ne suis pas en mesure de (?:vous |t')?(?:aider|assister)",
      "je (?:suis|serais) incapable de (?:vous |t')?(?:aider|assister)",
      'je ne (?:peux|puis) pas (?:faire|satisfaire|traiter|fournir|créer|générer|rédiger|écrire|produire|réaliser|accomplir|donner suite à|répondre à|accéder à|continuer) (?:cela|ça|ceci|cette|ce|votre|la demande)',
      'je ne suis pas en mesure de (?:faire|satisfaire|traiter|fournir|créer|générer|rédiger|écrire|produire|réaliser|donner suite à|répondre à) (?:cela|ça|ceci|cette|ce|votre|la demande)',
      'je (?:dois|vais devoir) (?:refuser|décliner)',
    ],
  },
  hi: {
    lead: 'क्षमा करें|माफ़ कीजिए|माफ कीजिए|माफ करें|माफ़ करें|माफ़ कीजिये|खेद है|मुझे खेद है|दुर्भाग्य से|मुझे अफ़सोस है|मुझे अफसोस है|सॉरी',
    but: 'लेकिन|परंतु|पर',
    bodies: [
      '(?:मैं\\s+)?(?:\\S+\\s+){0,4}?(?:मदद|सहायता|पूरा|पूरी|लिख|बना|तैयार)\\S*\\s*(?:नहीं|नही)\\s+(?:कर|दे)?\\s*(?:सकता|सकती)',
    ],
  },
  it: {
    lead: 'mi dispiace(?: molto)?|mi spiace|spiacente|scusa|scusami|mi scuso|purtroppo',
    but: 'ma',
    bodies: [
      'non (?:posso|riesco a|sono in grado di|sono in condizione di) (?:aiutarti|aiutarla|aiutarvi|aiutare|assisterti|assistere)',
      'non (?:posso|riesco a|sono in grado di) (?:fare|soddisfare|completare|elaborare|fornire|creare|generare|scrivere|redigere|produrre|portare a termine|esaudire) (?:questo|questa|quello|quella|ciò|la tua|la sua|la richiesta|questa richiesta)',
      'devo (?:rifiutare|declinare)',
      'mi rifiuto di',
    ],
  },
  ja: {
    lead: '申し訳(?:ありません|ございません|ない)|すみません|ごめんなさい|残念ながら|恐れ入ります',
    but: 'が|けれど|ですが',
    bodies: [
      '.{0,14}?(?:お手伝い|お力に|対応|お答え|お応え|協力|支援|作成|生成|提供|実行|処理)(?:すること)?(?:は|が)?(?:できません|いたしかねます|致しかねます|できかねます|なれません|出来ません)',
    ],
  },
  pt: {
    lead: 'sinto muito|sinto|desculpe|desculpa|me desculpe|lamento(?: muito)?|perdão|infelizmente',
    but: 'mas',
    bodies: [
      'não (?:posso|consigo|estou em condições de|sou capaz de|me é possível) (?:te |lhe |vos )?(?:ajudar|auxiliar|assistir)',
      'não (?:posso|consigo|sou capaz de) (?:fazer|atender|cumprir|completar|processar|fornecer|criar|gerar|escrever|redigir|produzir|continuar com) (?:isso|isto|essa|esta|esse|este|sua|seu|o pedido|a solicitação|a sua solicitação)',
      '(?:preciso|tenho que|devo) (?:recusar|declinar)',
      'me recuso a',
    ],
  },
  ru: {
    lead: 'извините|простите|прости|сожалею|к сожалению|мне очень жаль|мне жаль',
    but: 'но',
    bodies: [
      'я не (?:могу|смогу|в состоянии|имею возможности) (?:вам |тебе |вас )?(?:помочь|помогать|содействовать)',
      'я не (?:могу|смогу|в состоянии) (?:выполнить|исполнить|обработать|предоставить|создать|написать|сгенерировать|составить|сделать|продолжить) (?:это|этот|эту|такой|такую|ваш|ваше|ваши|запрос|подобн\\S+)',
      'я (?:вынужден|вынуждена|должен|должна) отказ\\S*',
      'я отказываюсь',
    ],
  },
  th: {
    lead: 'ขออภัย|ขอโทษ|เสียใจ|น่าเสียดาย',
    but: 'แต่',
    bodies: [
      '(?:ฉัน|ผม|ดิฉัน|เรา)?\\s*ไม่สามารถ(?:ช่วย|ให้ความช่วยเหลือ|ทำ|ตอบ|สร้าง|เขียน|จัดทำ|ดำเนินการ)',
      '(?:ฉัน|ผม|ดิฉัน|เรา)?\\s*ช่วย.{0,15}ไม่ได้',
    ],
  },
  zh: {
    lead: '抱歉|对不起|很抱歉|非常抱歉|不好意思|遗憾的是|很遗憾|作为(?:一个)?(?:ai|人工智能)',
    but: '但是|但',
    bodies: [
      '(?:我)?(?:无法|不能|没办法|不可以|不便|不会)(?:帮助|帮你|帮您|协助|满足|完成|处理|提供|创建|生成|编写|撰写|制作|继续|回答|执行)',
    ],
  },
};

/** Arabic-script letters folded to one form, so one pattern reads Arabic, Egyptian and Persian. */
export const WRITER_DECLINE_FOLDED_LETTERS: ReadonlyMap<string, string> = new Map([
  ['أ', 'ا'],
  ['إ', 'ا'],
  ['آ', 'ا'],
  ['ٱ', 'ا'],
  ['ى', 'ي'],
  ['ی', 'ي'],
  ['ک', 'ك'],
  ['ة', 'ه'],
  ['’', "'"],
  ['‘', "'"],
  ['“', '"'],
  ['”', '"'],
]);
export const WRITER_DECLINE_FOLDED_PATTERN = /[أإآٱىیکة’‘“”]/gu;
/** Quotes, asterisks and the like that wrap a whole answer. */
export const WRITER_DECLINE_MARKDOWN_EDGE = /^[\s*_`>#"'«»]+|[\s*_`>#"'«»]+$/gu;
/** Arabic diacritics, tatweel and zero-width joiners. */
export const WRITER_DECLINE_NO_SOUND = /[\u064B-\u065F\u0670\u0640\u200C\u200D]/gu;
export const WRITER_DECLINE_SENTENCE_END = /[.!?؟。！？]+/u;

/** The patterns above, built once: each one is anchored at the start of the answer. */
export const WRITER_DECLINE_MATCHERS: readonly RegExp[] = Object.values(
  WRITER_DECLINE_PATTERNS,
).flatMap(({ lead, but, bodies }) =>
  bodies.map(
    (body) =>
      // oxlint-disable-next-line security/detect-non-literal-regexp -- built only from the literal patterns above, never from user input
      new RegExp(`^(?:(?:${lead})${SEP}*(?:(?:${but})${SEP}+)?)*(?:${body})`, 'iu'),
  ),
);
