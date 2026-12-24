/** The slice of the HTTP response that says whether the caller is still there. */
export type StartResponse = {
  writableFinished: boolean;
  on(event: 'close', listener: () => void): unknown;
};

/** One request to start a media job, while its caller waits. */
export type StartRequest = {
  receivedAt: number;
  callerGone: boolean;
  /** True once the gate has let it through or refused it. */
  checked: boolean;
  response: StartResponse;
};
