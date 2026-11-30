export type DownloadHopResolution = {
  resolve: (host: string) => Promise<string[]>;
};
