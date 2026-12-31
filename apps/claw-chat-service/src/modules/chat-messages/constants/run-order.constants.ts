/** Newest rows read to see whether a newer message overtook a run: a turn adds a handful at most. */
// invariant(math): a turn writes a handful of rows, so this window always reaches the previous turns.
export const RUN_ORDER_FETCH_LIMIT = 20;
