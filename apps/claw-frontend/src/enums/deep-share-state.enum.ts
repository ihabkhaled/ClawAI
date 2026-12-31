/** How far a shared research is, as research-service tells an anonymous reader. */
export enum DeepShareState {
  WAITING = 'waiting',
  WORKING = 'working',
  WRITING = 'writing',
  FINISHED = 'finished',
  STOPPED = 'stopped',
}
