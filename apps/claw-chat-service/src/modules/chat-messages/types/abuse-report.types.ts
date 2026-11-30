import type { ResearchMode } from '../../../common/enums/research-mode.enum';

/** One chat turn's typed text and the research mode it was sent with. */
export type PastedLinkTurn = {
  userId: string;
  /** Only what the user typed: never quotes, attachments, model output or search results. */
  content: string;
  researchMode: ResearchMode | undefined;
};
