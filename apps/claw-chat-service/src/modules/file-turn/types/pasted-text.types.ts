import type { PasteCutStrength } from '../enums/paste-cut-strength.enum';

/** The material that is left when one sentence is taken for the request. */
export type PasteCut = { strength: PasteCutStrength; rest: string };

export type PasteWord = {
  /** Where it starts in its sentence. */
  start: number;
  /** Names the asked file type. */
  isFormat: boolean;
  /** That, or the word "file". */
  isFile: boolean;
  isVerb: boolean;
  /** "as", "into": what follows is what it has to become. */
  isTarget: boolean;
  /** "for", "of": what follows still belongs to it. */
  connects: boolean;
  /** Any word an instruction is made of. */
  isKnown: boolean;
};

export type PasteSentence = {
  words: PasteWord[];
  namesFile: boolean;
  /** Ends in a colon, so something follows it. */
  isLead: boolean;
  /** Asks for the file in a script with no spaces between words. */
  asksUnspaced: boolean;
};
