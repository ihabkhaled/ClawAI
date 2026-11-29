import type { z } from 'zod';

import {
  HIGHLIGHT_BRIEF_MAX_ALIASES,
  HIGHLIGHT_BRIEF_MAX_CLAIM_CHARS,
  HIGHLIGHT_BRIEF_MAX_ENTITIES,
  HIGHLIGHT_BRIEF_MAX_FACTS,
  HIGHLIGHT_BRIEF_MAX_GLOSSARY,
  HIGHLIGHT_BRIEF_MAX_GREAT_PLAYS,
  HIGHLIGHT_BRIEF_MAX_MEANING_CHARS,
  HIGHLIGHT_BRIEF_MAX_NOTE_CHARS,
  HIGHLIGHT_BRIEF_MAX_RULES,
  HIGHLIGHT_BRIEF_MAX_TERM_CHARS,
} from '../../contracts/constants/highlight-schema.constants';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import {
  type highlightBriefReplySchema,
  highlightEntityDraftSchema,
  highlightFactDraftSchema,
  highlightGlossaryDraftSchema,
  highlightGreatPlayDraftSchema,
  highlightRuleDraftSchema,
} from '../schemas/highlight-research-reply.schema';
import type {
  HighlightBriefSource,
  HighlightGroundedBrief,
  HighlightGroundedList,
} from '../types/highlight-research-stage.types';
import {
  highlightCitation,
  highlightDigitRuns,
  highlightMatchText,
  highlightPlainEntry,
} from './highlight-citation.utility';

/** The items of one list that pass their shape, their text and their citation checks. */
function groundList<TDraft, TEntry>(
  items: readonly unknown[],
  schema: z.ZodType<TDraft>,
  maxEntries: number,
  ground: (draft: TDraft) => TEntry | null,
): HighlightGroundedList<TEntry> {
  const entries: TEntry[] = [];
  for (const item of items) {
    if (entries.length >= maxEntries) break;
    const draft = schema.safeParse(item);
    const entry = draft.success ? ground(draft.data) : null;
    if (entry !== null) entries.push(entry);
  }
  return { entries, dropped: items.length - entries.length };
}

function plainTerms(values: readonly string[]): string[] {
  return values
    .flatMap((value) => highlightPlainEntry(value, HIGHLIGHT_BRIEF_MAX_TERM_CHARS) ?? [])
    .slice(0, HIGHLIGHT_BRIEF_MAX_ALIASES);
}

function occursIn(value: string, citedText: string): boolean {
  return citedText.includes(highlightMatchText(value));
}

function groundGlossary(
  item: z.infer<typeof highlightGlossaryDraftSchema>,
  sources: readonly HighlightBriefSource[],
): HighlightResearchBrief['glossary'][number] | null {
  const found = highlightCitation(item, sources);
  const term = highlightPlainEntry(item.term, HIGHLIGHT_BRIEF_MAX_TERM_CHARS);
  const meaning = highlightPlainEntry(item.meaning, HIGHLIGHT_BRIEF_MAX_MEANING_CHARS);
  if (found === null || term === null || meaning === null) return null;
  const aliases = plainTerms(item.aliases).filter((alias) => occursIn(alias, found.citedText));
  const grounded = occursIn(term, found.citedText) || aliases.length > 0;
  return grounded ? { term, aliases, meaning } : null;
}

function groundEntity(
  item: z.infer<typeof highlightEntityDraftSchema>,
  sources: readonly HighlightBriefSource[],
): HighlightResearchBrief['entities'][number] | null {
  const found = highlightCitation(item, sources);
  const name = highlightPlainEntry(item.name, HIGHLIGHT_BRIEF_MAX_TERM_CHARS);
  const note = highlightPlainEntry(item.note, HIGHLIGHT_BRIEF_MAX_NOTE_CHARS);
  if (found === null || name === null || note === null) return null;
  const aliases = plainTerms(item.aliases).filter((alias) => occursIn(alias, found.citedText));
  const grounded = occursIn(name, found.citedText) || aliases.length > 0;
  return grounded ? { name, aliases, kind: item.kind, note } : null;
}

function groundRule(
  item: z.infer<typeof highlightRuleDraftSchema>,
  sources: readonly HighlightBriefSource[],
): string | null {
  const cited = highlightCitation(item, sources) !== null;
  return cited ? highlightPlainEntry(item.text, HIGHLIGHT_BRIEF_MAX_CLAIM_CHARS) : null;
}

function groundGreatPlay(
  item: z.infer<typeof highlightGreatPlayDraftSchema>,
  sources: readonly HighlightBriefSource[],
): HighlightResearchBrief['greatPlays'][number] | null {
  const label = highlightPlainEntry(item.label, HIGHLIGHT_BRIEF_MAX_TERM_CHARS);
  const why = highlightPlainEntry(item.why, HIGHLIGHT_BRIEF_MAX_CLAIM_CHARS);
  const cited = highlightCitation(item, sources) !== null;
  return cited && label !== null && why !== null
    ? { label, why, mood: plainTerms(item.mood) }
    : null;
}

function groundFact(
  item: z.infer<typeof highlightFactDraftSchema>,
  sources: readonly HighlightBriefSource[],
): HighlightResearchBrief['facts'][number] | null {
  const found = highlightCitation(item, sources);
  const claim = highlightPlainEntry(item.claim, HIGHLIGHT_BRIEF_MAX_CLAIM_CHARS);
  if (found === null || claim === null) return null;
  const quoted = new Set(highlightDigitRuns(item.quote));
  if (highlightDigitRuns(claim).some((digits) => !quoted.has(digits))) return null;
  return {
    claim,
    volatility: item.volatility,
    corroboration: found.hosts > 1 ? 'MULTI' : 'SINGLE',
    afterUpload: item.volatility === 'BREAKING',
  };
}

/**
 * The model's draft checked against the sources it was given. An entry survives only when it quotes
 * one of its sources word for word, a term or name occurs there, and every number of a claim is in
 * its quote. Model memory never enters. A quote proves the source says it, not that it is true.
 * Search results carry no reliable date, so a BREAKING fact is marked `afterUpload` and never
 * reaches a title.
 */
export function groundHighlightBrief(
  reply: z.infer<typeof highlightBriefReplySchema>,
  sources: readonly HighlightBriefSource[],
): HighlightGroundedBrief {
  const glossary = groundList(
    reply.glossary,
    highlightGlossaryDraftSchema,
    HIGHLIGHT_BRIEF_MAX_GLOSSARY,
    (item) => groundGlossary(item, sources),
  );
  const entities = groundList(
    reply.entities,
    highlightEntityDraftSchema,
    HIGHLIGHT_BRIEF_MAX_ENTITIES,
    (item) => groundEntity(item, sources),
  );
  const rules = groundList(
    reply.rules,
    highlightRuleDraftSchema,
    HIGHLIGHT_BRIEF_MAX_RULES,
    (item) => groundRule(item, sources),
  );
  const greatPlays = groundList(
    reply.greatPlays,
    highlightGreatPlayDraftSchema,
    HIGHLIGHT_BRIEF_MAX_GREAT_PLAYS,
    (item) => groundGreatPlay(item, sources),
  );
  const facts = groundList(
    reply.facts,
    highlightFactDraftSchema,
    HIGHLIGHT_BRIEF_MAX_FACTS,
    (item) => groundFact(item, sources),
  );
  return {
    glossary: glossary.entries,
    entities: entities.entries,
    rules: rules.entries,
    greatPlays: greatPlays.entries,
    facts: facts.entries,
    droppedEntries: [glossary, entities, rules, greatPlays, facts].reduce(
      (total, list) => total + list.dropped,
      0,
    ),
  };
}
