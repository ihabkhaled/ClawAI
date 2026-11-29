/** One `open … close` span: where `open` starts and ends, and where `close` starts and ends. */
export type LazySpan = { start: number; bodyStart: number; bodyEnd: number; end: number };
