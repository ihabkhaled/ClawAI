import type { AnswerPicturesState } from '@/enums/answer-pictures-state.enum';
import type { TranslateFunction } from '@/types/i18n.types';

/** A picture from a page the answer used. The bytes are the reader's own copy; `url` is the page. */
export type AnswerPicture = {
  fileId: string;
  title: string;
  url: string;
  width: number;
  height: number;
};

export type AnswerPicturesResponse = { state: AnswerPicturesState; items: AnswerPicture[] };

export type AnswerPicturesSettings = {
  enabled: boolean;
  windowMinutes: number;
  workMaxSeconds: number;
};

/** The stored message behind an answer: what the picture cards are asked for by. */
export type AnswerMessageRef = { id: string; createdAt: string };

export type PictureCardsProps = { message: AnswerMessageRef; metadata: unknown };

export type UseAnswerPicturesReturn = { t: TranslateFunction; items: AnswerPicture[] };

export type PictureCardProps = { picture: AnswerPicture };

export type UsePictureCardReturn = {
  t: TranslateFunction;
  blobUrl: string | null;
  isUnavailable: boolean;
  /** The page the picture came from; null when its address is not a web address. */
  pageUrl: string | null;
  site: string;
  filename: string;
  handleImageError: () => void;
};
