import { createBlockTracker } from './translation-blocks.utility';

/**
 * Splits Markdown into pieces of about `limit` characters at blank lines, never inside a code
 * fence or a maths block. A single block longer than the limit stays whole: cutting it would cut a
 * sentence.
 */
export function splitMarkdownForTranslation(markdown: string, limit: number): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLength = 0;
  const track = createBlockTracker();
  for (const line of markdown.split('\n')) {
    const isInside = track(line);
    const isBoundary = !isInside && line.trim() === '';
    if (isBoundary && currentLength >= limit) {
      chunks.push(current.join('\n'));
      current = [];
      currentLength = 0;
      continue;
    }
    current.push(line);
    currentLength += line.length + 1;
  }
  if (current.length > 0) chunks.push(current.join('\n'));
  return chunks.filter((chunk) => chunk.trim() !== '');
}
