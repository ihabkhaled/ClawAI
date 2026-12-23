/** A number too large or too precise for a JavaScript number: its source text is kept as written. */
export class RawNumber {
  constructor(readonly text: string) {}

  toString(): string {
    return this.text;
  }
}
