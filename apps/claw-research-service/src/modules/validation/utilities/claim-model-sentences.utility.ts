import { TRANSCRIPT_MARKER_PATTERN } from '../../../common/constants/media-research.constants';
import { filterPromptInjection } from '../../../common/utilities/content-safety.utility';
import { sharedTokenCount } from '../../research/utilities/thread-memory.utility';
import { CLAIM_MAX_SOURCE_CHARS } from '../constants/claim.constants';
import {
  CLAIM_MODEL_ADDRESSED_PATTERNS,
  CLAIM_MODEL_LONG_SENTENCE_CHARS,
  CLAIM_MODEL_MAX_INPUT_CHARS,
  CLAIM_MODEL_MAX_SENTENCE_CHARS,
  CLAIM_MODEL_MAX_SENTENCES,
  CLAIM_MODEL_MAX_SOURCES,
  CLAIM_MODEL_MIN_SENTENCE_CHARS,
  CLAIM_MODEL_MIN_UNSPACED_CHARS,
  CLAIM_MODEL_SENTENCE_CLOSE_PATTERN,
  CLAIM_MODEL_SENTENCES_PER_SOURCE,
  CLAIM_MODEL_TABLE_PIPE_PATTERN,
} from '../constants/claim-model.constants';
import { CLAIM_QUESTION_END_PATTERN } from '../constants/claim-wording.constants';
import { UNSPACED_SCRIPT_PATTERN } from '../constants/text.constants';
import { isHedged } from './claim-model-guards.utility';
import { claimTokensOf, readableText, sentencesOf } from './research-text.utility';
import { baseScoreOf, sourceClassOf } from './source-score.utility';
import { clusterSyndicated } from './syndication.utility';
import type { ModelSentence, ReadableSource } from '../types/claim-model.types';
import type { ValidationItem } from '../types/validation.types';

/** Whether a text talks to a model: such a source is never compared by one. */
export function addressesAModel(text: string): boolean {
  return (
    filterPromptInjection(text).detected.length > 0 ||
    CLAIM_MODEL_ADDRESSED_PATTERNS.some((pattern) => pattern.test(text))
  );
}

/**
 * The sentences offered to the model: from one representative of each
 * independent story (a copy is the same text), never from a source that talks to
 * a model, never a question, a possibility or a table row. Bounded per source and
 * in total, taken in turn so every source gets its share.
 */
export function modelSentencesOf(items: readonly ValidationItem[], topic: string): ModelSentence[] {
  const sources = readableSources(items, claimTokensOf(topic));
  const picked: Array<{ source: number; text: string }> = [];
  let characters = 0;
  for (let round = 0; round < CLAIM_MODEL_SENTENCES_PER_SOURCE; round += 1) {
    for (const [index, source] of sources.entries()) {
      const text = source.sentences.at(round);
      if (
        text === undefined ||
        picked.length >= CLAIM_MODEL_MAX_SENTENCES ||
        characters + text.length > CLAIM_MODEL_MAX_INPUT_CHARS
      ) {
        continue;
      }
      picked.push({ source: index, text });
      characters += text.length;
    }
  }
  return picked
    .sort((left, right) => left.source - right.source)
    .flatMap((entry, position) => {
      const source = sources.at(entry.source);
      return source === undefined
        ? []
        : [
            {
              id: `S${String(position + 1)}`,
              source: String.fromCodePoint(65 + entry.source),
              itemId: source.item.id,
              clusterId: source.clusterId,
              text: entry.text,
            },
          ];
    });
}

function readableSources(
  items: readonly ValidationItem[],
  topic: ReadonlySet<string>,
): ReadableSource[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const weight = (item: ValidationItem): number =>
    baseScoreOf(sourceClassOf(item)) + (item.source === 'search' ? 0 : 1);
  return clusterSyndicated(items)
    .flatMap((cluster) => {
      const members = cluster.itemIds.flatMap((id) => byId.get(id) ?? []);
      const item = byId.get(cluster.representativeItemId);
      if (item === undefined || item.thin === true || members.some(talksToAModel)) {
        return [];
      }
      const sentences = bestSentencesOf(item, topic);
      return sentences.length === 0 ? [] : [{ item, clusterId: cluster.id, sentences }];
    })
    .sort((left, right) => weight(right.item) - weight(left.item))
    .slice(0, CLAIM_MODEL_MAX_SOURCES);
}

function talksToAModel(item: ValidationItem): boolean {
  return addressesAModel(item.snippet.slice(0, CLAIM_MAX_SOURCE_CHARS));
}

/**
 * The source's sentences closest to the question, in page order on a tie. A page
 * in another language shares no word with the question, so its lead sentences win.
 */
function bestSentencesOf(item: ValidationItem, topic: ReadonlySet<string>): string[] {
  const lines = sentencesOf(readableText(item.snippet.slice(0, CLAIM_MAX_SOURCE_CHARS)))
    .map((line) => line.replace(TRANSCRIPT_MARKER_PATTERN, ''))
    .filter(isComparableSentence);
  return [...new Set(lines)]
    .map((text, position) => ({
      text,
      position,
      shared: sharedTokenCount(topic, claimTokensOf(text)),
    }))
    .sort((left, right) => right.shared - left.shared || left.position - right.position)
    .slice(0, CLAIM_MODEL_SENTENCES_PER_SOURCE)
    .map(({ text }) => text);
}

/** A whole sentence of running text that states something. */
export function isComparableSentence(text: string): boolean {
  const minimum = UNSPACED_SCRIPT_PATTERN.test(text)
    ? CLAIM_MODEL_MIN_UNSPACED_CHARS
    : CLAIM_MODEL_MIN_SENTENCE_CHARS;
  return (
    text.length >= minimum &&
    text.length <= CLAIM_MODEL_MAX_SENTENCE_CHARS &&
    (CLAIM_MODEL_SENTENCE_CLOSE_PATTERN.test(text) ||
      text.length >= CLAIM_MODEL_LONG_SENTENCE_CHARS) &&
    !CLAIM_QUESTION_END_PATTERN.test(text) &&
    !CLAIM_MODEL_TABLE_PIPE_PATTERN.test(text) &&
    !isHedged(text)
  );
}
