import { TSV_COLUMNS, TSV_WORD_LEVEL } from './ocr.constants';
import type { OcrWord } from './ocr.types';

/** The words of tesseract's TSV output. Lines that do not have its shape are ignored. */
export function parseTsv(tsv: string): OcrWord[] {
  const words: OcrWord[] = [];
  for (const line of tsv.split('\n')) {
    const fields = line.replace(/\r$/u, '').split('\t');
    if (fields.length < TSV_COLUMNS || fields[0] !== TSV_WORD_LEVEL) {
      continue;
    }
    const [left = 0, top = 0, width = 0, height = 0, confidence = -1] = fields
      .slice(6, 11)
      .map(Number);
    const text = fields
      .slice(TSV_COLUMNS - 1)
      .join(' ')
      .trim();
    if (text !== '' && confidence >= 0) {
      words.push({ left, top, width, height, confidence, text });
    }
  }
  return words;
}

/** Mean confidence weighted by characters, so a stray speck does not outweigh a paragraph. */
export function meanConfidence(words: readonly OcrWord[]): number {
  let total = 0;
  let characters = 0;
  for (const word of words) {
    total += word.confidence * word.text.length;
    characters += word.text.length;
  }
  return characters === 0 ? 0 : Math.round(total / characters);
}
