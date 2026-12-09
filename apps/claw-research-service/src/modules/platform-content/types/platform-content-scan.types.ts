/** The scanner's verdict on one body. No verdict (down, unsure, odd answer) is a refusal. */
export type PlatformContentScanVerdict = { clean: true } | { clean: false; reason: string };

export type PlatformContentScanRequest = {
  bytes: Buffer;
  filename: string;
  mimeType: string;
  signal: AbortSignal;
};

export type PlatformContentScanName = { filename: string; mimeType: string };
