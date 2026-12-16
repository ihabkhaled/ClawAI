// Scoring functions for the STT accuracy benchmark. Pure, no I/O, no dependencies.
// Limit (by design): number WORDS are not converted to digits ("three thousand" vs "3000" counts as an error).

const ARABIC_DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const TATWEEL = /ـ/g;
const DIGIT_BLOCKS = [0x0660, 0x06f0, 0x0966]; // Arabic-Indic, Persian, Devanagari

export const CER_LANGUAGES = new Set(['ja', 'zh']);

/** Pass bars proposed in docs/09-testing/stt-accuracy-benchmark.md. Rates are fractions. */
export const PASS_BARS = {
  wer: { msa: 0.15, european: 0.15, dialect: 0.25, codeSwitched: 0.2, other: 0.2 },
  numeric: 0.05,
};

export function mapDigits(text) {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const base = DIGIT_BLOCKS.find((b) => cp >= b && cp <= b + 9);
    out += base === undefined ? ch : String(cp - base);
  }
  return out;
}

export function normalize(text, language = 'en') {
  let t = String(text ?? '').normalize('NFKC');
  t = mapDigits(t);
  if (language === 'ar') {
    t = t
      .replace(ARABIC_DIACRITICS, '')
      .replace(TATWEEL, '')
      .replace(/[أإآٱ]/g, 'ا') // alef variants
      .replace(/ى/g, 'ي') // alef maqsura -> yaa
      .replace(/ة/g, 'ه'); // taa marbuta -> haa
  }
  t = t.toLowerCase();
  t = t.replace(/(\d)[,٬٫.](?=\d{3}\b)/g, '$1'); // 3,500 / 3.500 -> 3500
  t = t.replace(/[\p{P}\p{S}]/gu, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

export function tokens(text, language) {
  const n = normalize(text, language);
  if (CER_LANGUAGES.has(language)) return [...n.replace(/\s+/g, '')];
  return n === '' ? [] : n.split(' ');
}

export function editDistance(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** WER for space-delimited languages, CER for ja and zh. Returns errors, reference length, rate. */
export function errorRate(reference, hypothesis, language) {
  const ref = tokens(reference, language);
  const hyp = tokens(hypothesis, language);
  const errors = editDistance(ref, hyp);
  return {
    unit: CER_LANGUAGES.has(language) ? 'CER' : 'WER',
    errors,
    length: ref.length,
    rate: ref.length === 0 ? (hyp.length === 0 ? 0 : 1) : errors / ref.length,
  };
}

function countMissing(refTokens, hypTokens, hypCompact) {
  const pool = new Map();
  for (const t of hypTokens) pool.set(t, (pool.get(t) ?? 0) + 1);
  let missing = 0;
  for (const t of refTokens) {
    const left = pool.get(t) ?? 0;
    if (left > 0) pool.set(t, left - 1);
    else if (!hypCompact.includes(t)) missing += 1; // "MG 7" or "055 1234" still counts as found
  }
  return missing;
}

const compact = (text, language) => normalize(text, language).replace(/ /g, '');

/** Numeric tokens (digit runs) of the reference that are absent from the hypothesis. */
export function numericErrorRate(reference, hypothesis, language) {
  const ref = normalize(reference, language).match(/\d+/g) ?? [];
  const hyp = normalize(hypothesis, language).match(/\d+/g) ?? [];
  const missing = countMissing(ref, hyp, compact(hypothesis, language));
  return {
    errors: missing,
    length: ref.length,
    rate: ref.length === 0 ? null : missing / ref.length,
  };
}

const LATIN_LETTER = /[a-z]/;

/**
 * Latin-script tokens containing a letter (MG7, audi, iphone) inside a NON-Latin sentence.
 * Not applicable (null) when the reference is itself Latin script.
 */
export function brandErrorRate(reference, hypothesis, language, scriptKind) {
  if (scriptKind === 'latin') return { errors: 0, length: 0, rate: null };
  const ref = normalize(reference, language)
    .split(' ')
    .filter((t) => LATIN_LETTER.test(t));
  const hyp = normalize(hypothesis, language).split(' ').filter(Boolean);
  const missing = countMissing(ref, hyp, compact(hypothesis, language));
  return {
    errors: missing,
    length: ref.length,
    rate: ref.length === 0 ? null : missing / ref.length,
  };
}

/** Which pass bar applies to a corpus item. */
export function barFor(item) {
  if (item.tags?.includes('codeswitch')) return PASS_BARS.wer.codeSwitched;
  if (item.tags?.includes('dialect')) return PASS_BARS.wer.dialect;
  if (item.id.startsWith('ar-msa')) return PASS_BARS.wer.msa;
  if (['en', 'es', 'fr', 'de', 'pt'].includes(item.language)) return PASS_BARS.wer.european;
  return PASS_BARS.wer.other;
}

/** Pool errors/length over many clips (micro-average) so long clips weigh more. */
export function pool(parts) {
  const errors = parts.reduce((s, p) => s + p.errors, 0);
  const length = parts.reduce((s, p) => s + p.length, 0);
  return { errors, length, rate: length === 0 ? null : errors / length };
}
