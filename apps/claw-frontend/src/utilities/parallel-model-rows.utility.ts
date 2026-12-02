import type { GroupedModels, ParallelModelRow } from '@/types';

/** Image generators are not chat targets for Compare. */
const NON_CHAT_PROVIDER_PREFIX = 'IMAGE_';

/** The words a search can hit: what the row shows, the model id, the provider key and its heading. */
function searchableText(group: GroupedModels, model: GroupedModels['models'][number]): string {
  return [model.displayName, model.model, group.provider, group.label].join(' ').toLowerCase();
}

/**
 * Flattens the catalogue into heading and model rows for the virtualised model lists (Compare and
 * Highlight Studio). Like the chat picker, every word typed must be found in the model's name, id,
 * provider key or provider heading, so "ollama" lists that provider's models.
 */
export function buildParallelModelRows(
  groups: readonly GroupedModels[],
  query: string,
): ParallelModelRow[] {
  const words = query
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word !== '');
  const rows: ParallelModelRow[] = [];
  for (const group of groups) {
    if (group.provider.startsWith(NON_CHAT_PROVIDER_PREFIX)) {
      continue;
    }
    const models =
      words.length === 0
        ? group.models
        : group.models.filter((model) => {
            const text = searchableText(group, model);
            return words.every((word) => text.includes(word));
          });
    if (models.length === 0) {
      continue;
    }
    rows.push({ kind: 'group', key: group.provider, label: group.label });
    for (const model of models) {
      rows.push({ kind: 'model', model });
    }
  }
  return rows;
}

/** Stable Virtuoso key for a row. */
export function parallelModelRowKey(_index: number, row: ParallelModelRow): string {
  return row.kind === 'group'
    ? `group:${row.key}`
    : `model:${row.model.provider}:${row.model.model}`;
}
