import { z } from 'zod';

import {
  HIGHLIGHT_BRIEF_CATEGORIES,
  HIGHLIGHT_BRIEF_CORROBORATIONS,
  HIGHLIGHT_BRIEF_ENTITY_KINDS,
  HIGHLIGHT_BRIEF_MAX_ALIASES,
  HIGHLIGHT_BRIEF_MAX_BYTES,
  HIGHLIGHT_BRIEF_MAX_CLAIM_CHARS,
  HIGHLIGHT_BRIEF_MAX_ENTITIES,
  HIGHLIGHT_BRIEF_MAX_FACTS,
  HIGHLIGHT_BRIEF_MAX_GLOSSARY,
  HIGHLIGHT_BRIEF_MAX_GREAT_PLAYS,
  HIGHLIGHT_BRIEF_MAX_MEANING_CHARS,
  HIGHLIGHT_BRIEF_MAX_NOTE_CHARS,
  HIGHLIGHT_BRIEF_MAX_RULES,
  HIGHLIGHT_BRIEF_MAX_TERM_CHARS,
  HIGHLIGHT_BRIEF_MAX_TOPIC_CHARS,
  HIGHLIGHT_BRIEF_STATUSES,
  HIGHLIGHT_BRIEF_VOLATILITIES,
} from '../constants/highlight-schema.constants';
import { highlightPlainText as plainText } from './highlight-plain-text.schema';

const termSchema = plainText(HIGHLIGHT_BRIEF_MAX_TERM_CHARS);
const aliasesSchema = z.array(termSchema).max(HIGHLIGHT_BRIEF_MAX_ALIASES);

/**
 * What RESEARCH stored in `highlight_jobs.context_brief` and every later stage reads. It explains the
 * video's topic; it never proves that something happened in it, and it never changes a setting,
 * the visibility, the consent, an upload or the clip count. Every string is plain text. The reader
 * calls `safeParse`; an invalid brief counts as no brief (the job goes on without research).
 *
 * The stored brief (JSON text) is at most HIGHLIGHT_BRIEF_MAX_BYTES: every list is bounded, but the
 * bounds alone allow about 100 KB, so the byte limit is checked as well and the writer trims to fit.
 */
export const highlightResearchBriefSchema = z
  .object({
    /** Starts at 1; every refresh writes a higher one. A candidate stores the revision it saw. */
    revision: z.number().int().min(1),
    status: z.enum(HIGHLIGHT_BRIEF_STATUSES),
    category: z.enum(HIGHLIGHT_BRIEF_CATEGORIES),
    topic: plainText(HIGHLIGHT_BRIEF_MAX_TOPIC_CHARS),
    /** Language codes the model chose; free of any list, so they are plain short text. */
    sourceLanguage: plainText(16).nullable(),
    eventLanguage: plainText(16).nullable(),
    /** 0..1. Below 0.5 the status is LOW_CONFIDENCE. */
    confidence: z.number().min(0).max(1),
    glossary: z
      .array(
        z.object({
          term: termSchema,
          aliases: aliasesSchema,
          meaning: plainText(HIGHLIGHT_BRIEF_MAX_MEANING_CHARS),
        }),
      )
      .max(HIGHLIGHT_BRIEF_MAX_GLOSSARY),
    entities: z
      .array(
        z.object({
          name: termSchema,
          aliases: aliasesSchema,
          kind: z.enum(HIGHLIGHT_BRIEF_ENTITY_KINDS),
          note: plainText(HIGHLIGHT_BRIEF_MAX_NOTE_CHARS),
        }),
      )
      .max(HIGHLIGHT_BRIEF_MAX_ENTITIES),
    rules: z.array(plainText(HIGHLIGHT_BRIEF_MAX_CLAIM_CHARS)).max(HIGHLIGHT_BRIEF_MAX_RULES),
    greatPlays: z
      .array(
        z.object({
          label: termSchema,
          why: plainText(HIGHLIGHT_BRIEF_MAX_CLAIM_CHARS),
          mood: z.array(termSchema).max(HIGHLIGHT_BRIEF_MAX_ALIASES),
        }),
      )
      .max(HIGHLIGHT_BRIEF_MAX_GREAT_PLAYS),
    facts: z
      .array(
        z.object({
          claim: plainText(HIGHLIGHT_BRIEF_MAX_CLAIM_CHARS),
          volatility: z.enum(HIGHLIGHT_BRIEF_VOLATILITIES),
          corroboration: z.enum(HIGHLIGHT_BRIEF_CORROBORATIONS),
          /** The fact is newer than the video; it never reaches a title. */
          afterUpload: z.boolean(),
        }),
      )
      .max(HIGHLIGHT_BRIEF_MAX_FACTS),
    /** Entries a validator removed (a quote not found, a link or markup). */
    droppedEntries: z.number().int().min(0),
  })
  .refine(
    (brief) => Buffer.byteLength(JSON.stringify(brief), 'utf8') <= HIGHLIGHT_BRIEF_MAX_BYTES,
    {
      message: 'the brief is larger than the stored limit',
      // Only a brief whose lists and strings already passed their bounds is serialized.
      when: (payload) => payload.issues.length === 0,
    },
  );

export type HighlightResearchBrief = z.infer<typeof highlightResearchBriefSchema>;
