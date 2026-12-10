/** JSON.parse that answers null instead of throwing, so no parse error text (which quotes the input) escapes. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
