import {
  OPENROUTER_SPEECH_FALLBACK_MAX_CHARACTERS,
  OPENROUTER_SPEECH_MODEL_MAX_CHARACTERS,
  OPENROUTER_SPEECH_SENTENCE_END,
} from '../constants/openrouter-speech.constants';

export function openRouterSpeechLimit(model: string, override?: number): number {
  const modelLimit =
    OPENROUTER_SPEECH_MODEL_MAX_CHARACTERS.get(model.trim()) ??
    OPENROUTER_SPEECH_FALLBACK_MAX_CHARACTERS;
  return override !== undefined && Number.isInteger(override) && override > 0
    ? override
    : modelLimit;
}

function sentencesOf(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const match of text.matchAll(OPENROUTER_SPEECH_SENTENCE_END)) {
    const end = match.index + match[0].length;
    out.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length) {
    out.push(text.slice(start));
  }
  return out;
}

function splitLong(sentence: string, max: number): string[] {
  const out: string[] = [];
  let rest = sentence;
  while (rest.length > max) {
    const space = rest.lastIndexOf(' ', max);
    const cut = space > 0 ? space + 1 : max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  out.push(rest);
  return out;
}

/** Cuts text into pieces of at most `max` letters, only at sentence ends where one fits. */
export function splitSpeechText(text: string, max: number): string[] {
  const clean = text.trim();
  if (clean.length === 0) {
    return [];
  }
  if (clean.length <= max) {
    return [clean];
  }
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentencesOf(clean)) {
    for (const piece of sentence.length > max ? splitLong(sentence, max) : [sentence]) {
      if (current.length + piece.length > max && current.length > 0) {
        chunks.push(current.trim());
        current = '';
      }
      current += piece;
    }
  }
  if (current.trim().length > 0) {
    chunks.push(current.trim());
  }
  return chunks.filter((chunk) => chunk.length > 0);
}
