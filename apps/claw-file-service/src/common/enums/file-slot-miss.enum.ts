/** Why a repeated request got neither a new file nor the kept answer. */
export enum FileSlotMiss {
  /** An earlier delivery of the same request is working on it. */
  RUNNING = 'running',
  /** It was finished, and its answer is no longer kept. */
  GONE = 'gone',
  /** It was finished, and the kept answer cannot be read right now. */
  UNREAD = 'unread',
}
