import type { ConfirmationLocale } from '../types/save-to-context.types';

/** The languages the app is shown in; a page names its own in the `Accept-Language` header. */
// invariant(wire): the 13 locales of the web app (`Locale` in claw-frontend); one more ships with its translations.
export const APP_LANGUAGES: ReadonlySet<string> = new Set([
  'en',
  'ar',
  'fr',
  'it',
  'de',
  'es',
  'ru',
  'pt',
  'hi',
  'ja',
  'th',
  'fa',
  'zh',
]);

/** Letters of the script each non-Latin app language is written in. Everything else is Latin. */
export const HARNESS_LANGUAGE_SCRIPTS: ReadonlyMap<string, RegExp> = new Map([
  ['ar', /\p{Script=Arabic}/gu],
  ['fa', /\p{Script=Arabic}/gu],
  ['ru', /\p{Script=Cyrillic}/gu],
  ['hi', /\p{Script=Devanagari}/gu],
  ['th', /\p{Script=Thai}/gu],
  ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/gu],
  ['zh', /\p{Script=Han}/gu],
]);
export const HARNESS_LATIN_SCRIPT = /\p{Script=Latin}/gu;

// How a line's language is told from its letters. They describe how languages are written, not a limit an admin would set.
// invariant(math): a line in Arabic may be full of Latin product names, a line in English is not full of Arabic letters.
export const HARNESS_OWN_SCRIPT_MIN_SHARE = 0.1;
// invariant(math): half is the majority point; below it most letters of the line belong to another script.
export const HARNESS_LATIN_MIN_SHARE = 0.5;
// invariant(math): three common words of another Latin-script language; fewer are chance, so a short line stays.
export const HARNESS_WRONG_LATIN_SCORE = 6;
/** What a line quotes (a search, a title) is in the language of its source, so it says nothing about the line. */
export const HARNESS_QUOTED_PATTERN =
  /"[^"]{0,300}"|“[^”]{0,300}”|„[^“”]{0,300}[“”]|«[^»]{0,300}»|「[^」]{0,300}」|『[^』]{0,300}』|`[^`]{0,300}`/gu;
/** Marks a word as a web address or a file name: Latin letters in a line of any language. */
export const HARNESS_ADDRESS_MARK = /:\/\/|\w\.\w/u;
/** Letters of every script but Latin. */
export const HARNESS_NON_LATIN_LETTERS = /[^\p{Script=Latin}\P{L}]/gu;
/** Letters Arabic writes and Persian does not; without one, a line without Persian letters could be either. */
export const HARNESS_ARABIC_ONLY_LETTERS = /[ةيك]/u;

/** Last words of every prompt that writes a line of the work log. `{LANGUAGE}` is an English language name. */
export const HARNESS_LANGUAGE_RULE =
  'LANGUAGE OF "thinking" AND "narration": write both in {LANGUAGE}, and only in {LANGUAGE}. This holds whatever language the message, the earlier conversation, saved memories, files or web pages are written in. Every other field keeps its own rule.';

/** The same for a client that did not name the app's language, when the message does not show one either. */
export const HARNESS_LANGUAGE_RULE_UNKNOWN =
  'LANGUAGE OF "thinking" AND "narration": write both in the language of the user message itself, otherwise in English. Never take it from the earlier conversation, saved memories, files or web pages. Every other field keeps its own rule.';

/** The planned line of a turn that reads the platform's own site; no model writes it. */
export const SELF_CRAWL_NARRATIONS: Readonly<Record<ConfirmationLocale, string>> = {
  en: "You asked about this platform, so I'll read its own public site.",
  ar: 'سؤالك عن هذه المنصة، لذلك سأقرأ موقعها العام.',
  fr: 'Votre question porte sur cette plateforme, je vais donc lire son site public.',
  it: 'La domanda riguarda questa piattaforma, quindi leggerò il suo sito pubblico.',
  de: 'Die Frage betrifft diese Plattform, deshalb lese ich ihre öffentliche Website.',
  es: 'Tu pregunta es sobre esta plataforma, así que leeré su sitio público.',
  ru: 'Вопрос об этой платформе, поэтому я прочитаю её открытый сайт.',
  pt: 'A pergunta é sobre esta plataforma, por isso vou ler o site público dela.',
  hi: 'सवाल इस प्लेटफ़ॉर्म के बारे में है, इसलिए मैं इसकी सार्वजनिक वेबसाइट पढ़ूँगा।',
  ja: 'このプラットフォームについての質問なので、公式の公開サイトを読みます。',
  th: 'คำถามนี้เกี่ยวกับแพลตฟอร์มนี้ จึงจะอ่านเว็บไซต์สาธารณะของแพลตฟอร์ม',
  fa: 'پرسش شما درباره همین پلتفرم است، پس سایت عمومی آن را می‌خوانم.',
  zh: '您问的是本平台，所以我会先阅读它的公开网站。',
};
