import type { JsonObject, JsonValue } from '../../../common/types/json.types';
import {
  RESEARCH_RUN_LIST_OMITTED_ITEM_KEYS,
  RESEARCH_RUN_LIST_SNIPPET_ELLIPSIS,
  RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS,
} from '../constants/research-run-list.constants';
import type { ResearchRun } from '../../../generated/prisma';

const HIGH_SURROGATE_START = 0xd800;
const HIGH_SURROGATE_END = 0xdbff;

const isJsonObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A snippet cut to `maxChars` with the ellipsis inside that length; text that fits is returned as it is, so the
 * cut is idempotent. Never leaves half of an emoji (a lone high surrogate) at the cut.
 */
export function cutSnippetForList(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const keep = maxChars - RESEARCH_RUN_LIST_SNIPPET_ELLIPSIS.length;
  const last = text.charCodeAt(keep - 1);
  const end = last >= HIGH_SURROGATE_START && last <= HIGH_SURROGATE_END ? keep - 1 : keep;
  return `${text.slice(0, end).trimEnd()}${RESEARCH_RUN_LIST_SNIPPET_ELLIPSIS}`;
}

/** The same object when it holds none of the omitted keys, so an untouched run keeps its identity. */
function withoutOmittedKeys(item: JsonObject): JsonObject {
  const entries = Object.entries(item);
  const kept = entries.filter(([key]) => !RESEARCH_RUN_LIST_OMITTED_ITEM_KEYS.has(key));
  return kept.length === entries.length ? item : Object.fromEntries(kept);
}

function withCutSnippet(item: JsonObject): JsonObject {
  const snippet = item['snippet'];
  if (typeof snippet !== 'string' || snippet.length <= RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS) {
    return item;
  }
  return {
    ...item,
    snippet: cutSnippetForList(snippet, RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS),
    snippetTruncated: true,
  };
}

function toListItem(item: JsonValue): JsonValue {
  return isJsonObject(item) ? withCutSnippet(withoutOmittedKeys(item)) : item;
}

/**
 * The run as the runs LIST sends it: every evidence snippet cut to `RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS` with
 * `snippetTruncated: true` on each item that was cut (additive; absent when the whole snippet is there), and without
 * the `RESEARCH_RUN_LIST_OMITTED_ITEM_KEYS` of each item. Returns a copy; the stored row, `GET /research/runs/:id`
 * and every other caller keep everything. A run without a bundle `items` array (still RUNNING, failed early) is
 * returned as it is.
 */
export function toRunListView(run: ResearchRun): ResearchRun {
  const bundle = run.bundle;
  if (!isJsonObject(bundle)) {
    return run;
  }
  const items = bundle['items'];
  if (!Array.isArray(items)) {
    return run;
  }
  let changed = false;
  const listed = items.map((item) => {
    const next = toListItem(item);
    changed ||= next !== item;
    return next;
  });
  return changed ? { ...run, bundle: { ...bundle, items: listed } } : run;
}
