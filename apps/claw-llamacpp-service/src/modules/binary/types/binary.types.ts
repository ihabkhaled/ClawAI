export interface BinaryReleaseInfo {
  archiveUrl: string;
  archiveSha256: string;
  binaryName: string;
}

export interface ResolvedBinaryRelease {
  tag: string;
  archiveUrl: string;
  archiveSha256: string;
  assetName: string;
  binaryName: string;
}

export interface BinaryStatus {
  installed: boolean;
  version: string | null;
  platform: string | null;
  path: string | null;
}

export interface BinaryInstallResult {
  binaryPath: string;
  version: string;
  platform: string;
}

export interface RuntimeInfo {
  binaryVersion: string | null;
  platform: string;
  gpuBackend: string;
  binaryPath: string | null;
  capabilities: string[];
}
