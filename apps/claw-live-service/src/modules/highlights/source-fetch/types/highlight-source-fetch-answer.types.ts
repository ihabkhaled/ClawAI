import type { HighlightSourceFetchQuality } from '@claw/shared-types';
import type { z } from 'zod';

import type {
  highlightSourceFetchFactsItemSchema,
  highlightSourceFetchLinkItemSchema,
} from '../schemas/highlight-source-fetch-answer.schema';
import type { HighlightSourceFetchSettings } from './highlight-source-fetch.types';

/** A facts item after the schema read it. */
export type HighlightSourceFetchFactsItem = z.infer<typeof highlightSourceFetchFactsItemSchema>;

/** A download item after the schema read it. */
export type HighlightSourceFetchLinkItem = z.infer<typeof highlightSourceFetchLinkItemSchema>;

/** One listed video format with its numbers read. */
export type HighlightSourceFetchFormat = {
  width: number;
  height: number;
  bytes: number | null;
};

/** What a paid call needs once every gate passed: the opened settings and the quality to ask for. */
export type HighlightSourceFetchGate = {
  settings: HighlightSourceFetchSettings;
  quality: HighlightSourceFetchQuality;
};
