export type UrlSafetyOptions = {
  allowedHosts?: string[];
  /**
   * When true, private, loopback and internal hosts are permitted (a self-hosted GitLab or
   * another provider on the operator's own network). Cloud-metadata endpoints stay blocked in
   * every spelling, whatever this says. Opt in for admin-supplied URLs only; leave disabled for
   * URLs that come from untrusted sources.
   */
  allowPrivateHosts?: boolean;
};
