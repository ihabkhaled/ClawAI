import { INTEGER_KEY } from '../data.constants';
import type { KeyOrder } from '../data.types';

/** Where each key first stands, or undefined when an object keeps the order by itself. */
export function keyOrderOf(keys: Iterable<string>): KeyOrder | undefined {
  const order = new Map<string, number>();
  let isMoved = false;
  for (const key of keys) {
    if (!order.has(key)) {
      order.set(key, order.size);
      isMoved ||= INTEGER_KEY.test(key);
    }
  }
  return isMoved ? order : undefined;
}

/** The keys of valid JSON text (or JSON lines) in the order they were written. */
export function* jsonKeys(text: string): Generator<string> {
  let start = text.indexOf('"');
  while (start !== -1) {
    let end = text.indexOf('"', start + 1);
    while (end !== -1 && isEscaped(text, end)) {
      end = text.indexOf('"', end + 1);
    }
    if (end === -1) {
      return;
    }
    let next = end + 1;
    while (/\s/.test(text.charAt(next))) {
      next += 1;
    }
    if (text.charAt(next) === ':') {
      yield JSON.parse(text.slice(start, end + 1)) as string;
    }
    start = text.indexOf('"', next);
  }
}

function isEscaped(text: string, quote: number): boolean {
  let slashes = 0;
  while (text.charAt(quote - 1 - slashes) === '\\') {
    slashes += 1;
  }
  return slashes % 2 === 1;
}
