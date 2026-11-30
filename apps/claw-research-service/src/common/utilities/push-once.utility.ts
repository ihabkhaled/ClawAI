/** Appends each value the list does not already hold, keeping order. */
export function pushOnce(list: string[], ...values: string[]): void {
  for (const value of values) {
    if (!list.includes(value)) {
      list.push(value);
    }
  }
}
