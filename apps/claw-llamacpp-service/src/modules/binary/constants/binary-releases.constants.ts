import { type BinaryReleaseInfo } from '../types/binary.types';

// The ONE release this service installs (ADR-263). Every BINARY_RELEASES entry pins the SHA-256 that GitHub
// publishes for its asset (`gh api repos/ggml-org/llama.cpp/releases/tags/<tag> --jq '.assets[]|{name,digest}'`;
// llama.cpp ships no SHA256SUMS). To bump: change this tag AND every archiveUrl AND every archiveSha256 together,
// from that API; binary-resolver.spec.ts holds the digest table and fails on a mismatch.
export const PINNED_LLAMACPP_VERSION = 'b9095';

// One entry per platform key `detectPlatform` can return. The key set is the platform list; the URL is pinned to
// PINNED_LLAMACPP_VERSION. A missing, zero or malformed archiveSha256 makes the installer refuse the platform.
export const BINARY_RELEASES: Readonly<Record<string, BinaryReleaseInfo>> = Object.freeze({
  'win-x64-cuda12': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-win-cuda-12.4-x64.zip',
    archiveSha256: '76b380ecc505a3786733a2d583eb1dfe930fa326809bd4829fa861d67ad47621',
    binaryName: 'llama-server.exe',
  },
  'win-x64-cuda13': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-win-cuda-13.1-x64.zip',
    archiveSha256: '1cab75adafa534c7ac8a4b4ec3777a149a52a496bacf5a240fc6740a51bb99fa',
    binaryName: 'llama-server.exe',
  },
  'win-x64-vulkan': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-win-vulkan-x64.zip',
    archiveSha256: '297209d9f17ac0c25cd146c8e0b11bdb77fc672512aba84045e20ab0d51c96a9',
    binaryName: 'llama-server.exe',
  },
  'win-x64-cpu': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-win-cpu-x64.zip',
    archiveSha256: 'af06a08fd6d62d7333437d186642ea3c0d7bc41ca168b48d14cc0fcf8f0cf4af',
    binaryName: 'llama-server.exe',
  },
  // No standalone Linux CUDA archive in b9095 — Linux CUDA users get the CPU
  // base (libllama dynamically loads system CUDA libs when present).
  'linux-x64-cuda12': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-ubuntu-x64.tar.gz',
    archiveSha256: '167e12288da2dc4dcece7327010844edcfb18ee3a76eb45b2e232a04723865e6',
    binaryName: 'llama-server',
  },
  'linux-x64-vulkan': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-ubuntu-vulkan-x64.tar.gz',
    archiveSha256: '3ccb127c298abb2640911aac3e3d9221f197bbf6b7c1e0fedfb4a4dae1ab640b',
    binaryName: 'llama-server',
  },
  'linux-x64-rocm': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-ubuntu-rocm-7.2-x64.tar.gz',
    archiveSha256: 'c113fac42f91d9b35b6a0cc6652359517679d208de4c14bcc28c89b8700a606a',
    binaryName: 'llama-server',
  },
  'linux-x64-cpu': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-ubuntu-x64.tar.gz',
    archiveSha256: '167e12288da2dc4dcece7327010844edcfb18ee3a76eb45b2e232a04723865e6',
    binaryName: 'llama-server',
  },
  'linux-arm64-cpu': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-ubuntu-arm64.tar.gz',
    archiveSha256: '75d521555c5206dd5274953478ab794ea4b077c8a33a1626660ac9f40a3ea091',
    binaryName: 'llama-server',
  },
  'linux-arm64-vulkan': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-ubuntu-vulkan-arm64.tar.gz',
    archiveSha256: '2d87cb9ab9924460c700ddc1cbd4e0ea6acd27286acab8b03612e6d013ad5966',
    binaryName: 'llama-server',
  },
  'darwin-arm64-metal': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-macos-arm64.tar.gz',
    archiveSha256: '90fea82a8e712274adcdc90ceb6c993d959c1c49bbbb77b97584986c9e366bdd',
    binaryName: 'llama-server',
  },
  'darwin-x64-cpu': {
    archiveUrl:
      'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-b9095-bin-macos-x64.tar.gz',
    archiveSha256: 'a9e6c3967d2d0d96b5a72a4b5610b14945d8b8448e510a4b3d012a3c7284566f',
    binaryName: 'llama-server',
  },
});

export const BINARY_DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000;
export const BINARY_DOWNLOAD_HEADERS_TIMEOUT_MS = 30_000;
// The download and every redirect of it may only be on these hosts (GitHub's release CDN answers
// github.com/.../releases/download/... with a 302 to release-assets.githubusercontent.com, checked 2026-12-03).
export const BINARY_DOWNLOAD_ALLOWED_HOSTS: readonly string[] = Object.freeze([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);
export const BINARY_DOWNLOAD_MAX_REDIRECTS = 5;
// Largest pinned b9095 asset is 218 MB (win-cuda-12.4); 512 MiB leaves room for a bump, not for a runaway body.
export const BINARY_ARCHIVE_MAX_BYTES = 512 * 1024 * 1024;
export const BINARY_REQUIRED_FREE_BYTES = 1_073_741_824n;
