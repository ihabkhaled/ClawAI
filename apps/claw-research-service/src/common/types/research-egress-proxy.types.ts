export type ResearchEgressProxySeam = {
  /** `http://127.0.0.1:<port>` of the process's pinned egress proxy, started on first use. */
  url: () => Promise<string>;
};
