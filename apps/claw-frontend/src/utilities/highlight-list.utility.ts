/** The list without the item when it is there, with it appended when it is not. */
export function toggleHighlightItem<T>(items: readonly T[], item: T): T[] {
  return items.includes(item) ? items.filter((other) => other !== item) : [...items, item];
}
