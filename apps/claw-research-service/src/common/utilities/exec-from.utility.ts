/** The first match of the global `pattern` at or after `from`, leaving `lastIndex` at 0. */
export function execFrom(text: string, pattern: RegExp, from: number): RegExpExecArray | null {
  pattern.lastIndex = from;
  const match = pattern.exec(text);
  pattern.lastIndex = 0;
  return match;
}
