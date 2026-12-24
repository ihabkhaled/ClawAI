/**
 * One video model family priced by size. `id` is the bare price key; `heights` are the output
 * heights with a seeded `<id>@<height>p` row, cheapest first, so the last one is the dearest.
 * `matchesPrefix` also sends an unseeded sibling of the family (`gemini-omni-2`) to the dearest
 * row, because its own size table is unknown.
 */
export interface VideoSizedPriceFamily {
  readonly id: string;
  readonly heights: readonly number[];
  readonly matchesPrefix: string;
  /** True when the bare `id` row exists and is the price of the size the adapter sends today. */
  readonly bareRowIsAdapterSize: boolean;
}
