/** What deciding whether a run was overtaken reads off a stored message. */
export type RunOrderRow = {
  readonly id: string;
  readonly role: string;
  readonly metadata?: unknown;
};
