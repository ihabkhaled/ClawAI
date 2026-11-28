import type { ReactNode } from 'react';

import type { TextDirection } from '@/enums/text-direction.enum';

/** The slice of the HTML AST the direction plugin reads and writes. */
export type BidiHastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: BidiHastNode[];
};

/** One line of unrendered text (user bubble, streaming answer, reasoning). */
export type DirectionLine = {
  key: string;
  /** The line including its trailing newline, so joined lines equal the input. */
  text: string;
  /** `undefined` = no letters, inherit from the surrounding block. */
  direction: TextDirection | undefined;
};

export type BidiPlainTextProps = {
  content: string;
  className?: string;
  /** Rendered inside the last line (the streaming cursor). */
  trailing?: ReactNode;
};
