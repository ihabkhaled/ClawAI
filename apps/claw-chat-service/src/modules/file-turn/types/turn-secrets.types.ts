import type { FileOp, FileOpType } from '@claw/shared-types';

export type PasswordOp = Extract<FileOp, { type: FileOpType.PASSWORD }>;

/** The passwords of one message, by the name routing knows them under. */
export type TurnSecrets = {
  /** `SECRET_1` to its value. */
  secrets: Map<string, string>;
  /** Values clearly handed over, so they may protect a new file. */
  clearSecrets: Set<string>;
};

/** The request as the file is made from it. */
export type SettledRequest = TurnSecrets & {
  /** The user's words: a file's password masked, what they want printed as written. */
  words: string;
  ops: FileOp[];
};
