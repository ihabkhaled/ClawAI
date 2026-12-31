/** What one replica tells the others when a new turn begins on a thread. */
export type ReplaceMessage = {
  readonly key: string;
  readonly from: string;
};
