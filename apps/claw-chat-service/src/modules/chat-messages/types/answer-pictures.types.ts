import type { AnswerPicturesState } from '../enums/answer-pictures-state.enum';

/** One card. The bytes are the user's own short-lived file; `url` is the page the picture came from. */
export type AnswerPicture = {
  fileId: string;
  title: string;
  url: string;
  width: number;
  height: number;
};

/** What `metadata.answerPictures` holds. `token` names the run that may finish it. */
export type StoredAnswerPictures =
  | { state: AnswerPicturesState.WORKING; token: string; startedAtMs: number }
  | { state: AnswerPicturesState.READY; items: AnswerPicture[] }
  | { state: AnswerPicturesState.NONE };

export type AnswerPicturesResponse = { state: AnswerPicturesState; items: AnswerPicture[] };

/** Read by the web once, so nothing is asked per answer while the feature is off. */
export type AnswerPicturesSettings = {
  enabled: boolean;
  windowMinutes: number;
  /** The web stops asking after this long. */
  workMaxSeconds: number;
};

export type AnswerPicturesRequest = { messageId: string; userId: string };

/** A page an answer used. */
export type PictureSource = { url: string; title: string };

/** A page and the address of the picture it names. */
export type PictureCandidate = PictureSource & { pictureUrl: string };

/** A scanned copy waiting for its verdict; nothing is stored yet. */
export type PictureCopy = PictureSource & { base64: string; width: number; height: number };

/** A copy and, when a redirect led somewhere else, the address its bytes came from. */
export type FetchedPicture = { copy: PictureCopy; redirectedTo: string | null };

/** The run a check belongs to. */
export type PictureCheckRun = { userId: string; token: string };

export type AnswerPicturesJob = {
  messageId: string;
  userId: string;
  token: string;
  sources: PictureSource[];
};
