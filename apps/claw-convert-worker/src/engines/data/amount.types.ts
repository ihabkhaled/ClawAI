export type DecimalMark = '.' | ',';

/** A cell ready to compare: its text, and the number it holds if it is one. */
export type ComparedCell = { text: string; number: number | null };
