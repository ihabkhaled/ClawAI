export interface YtdlpRemoteTarget {
  /** `http://video-downloader:8099`. */
  url: string;
  /** The name of this container on the downloader's network: where its egress proxy listens. */
  proxyHost: string;
}

export interface YtdlpRunnerServer {
  readonly port: number;
  close(): Promise<void>;
}

export interface YtdlpRunnerFile {
  name: string;
  size: number;
}
