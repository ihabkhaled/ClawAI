import {
  BINARY_ARCHIVE_MAX_BYTES,
  BINARY_DOWNLOAD_ALLOWED_HOSTS,
  BINARY_RELEASES,
  PINNED_LLAMACPP_VERSION,
} from '../constants/binary-releases.constants';
import { isPinnedSha256 } from '../../../common/utilities';

// The assets this service installs, with the SHA-256 digests GitHub publishes for release b9095
// (`gh api repos/ggml-org/llama.cpp/releases/tags/b9095 --jq '.assets[]|{name,digest,size}'`,
// verified 2026-12-03). llama.cpp ships no SHA256SUMS file, so these pinned values are the trust
// anchor: a new release tag needs new digests from the same API.
const B9095_ASSETS: Readonly<Record<string, { sha256: string; size: number }>> = {
  'llama-b9095-bin-win-cuda-12.4-x64.zip': {
    sha256: '76b380ecc505a3786733a2d583eb1dfe930fa326809bd4829fa861d67ad47621',
    size: 218_442_058,
  },
  'llama-b9095-bin-win-cuda-13.1-x64.zip': {
    sha256: '1cab75adafa534c7ac8a4b4ec3777a149a52a496bacf5a240fc6740a51bb99fa',
    size: 137_262_866,
  },
  'llama-b9095-bin-win-vulkan-x64.zip': {
    sha256: '297209d9f17ac0c25cd146c8e0b11bdb77fc672512aba84045e20ab0d51c96a9',
    size: 33_688_176,
  },
  'llama-b9095-bin-win-cpu-x64.zip': {
    sha256: 'af06a08fd6d62d7333437d186642ea3c0d7bc41ca168b48d14cc0fcf8f0cf4af',
    size: 16_054_993,
  },
  'llama-b9095-bin-ubuntu-x64.tar.gz': {
    sha256: '167e12288da2dc4dcece7327010844edcfb18ee3a76eb45b2e232a04723865e6',
    size: 14_141_269,
  },
  'llama-b9095-bin-ubuntu-vulkan-x64.tar.gz': {
    sha256: '3ccb127c298abb2640911aac3e3d9221f197bbf6b7c1e0fedfb4a4dae1ab640b',
    size: 32_546_015,
  },
  'llama-b9095-bin-ubuntu-rocm-7.2-x64.tar.gz': {
    sha256: 'c113fac42f91d9b35b6a0cc6652359517679d208de4c14bcc28c89b8700a606a',
    size: 114_548_796,
  },
  'llama-b9095-bin-ubuntu-arm64.tar.gz': {
    sha256: '75d521555c5206dd5274953478ab794ea4b077c8a33a1626660ac9f40a3ea091',
    size: 11_210_935,
  },
  'llama-b9095-bin-ubuntu-vulkan-arm64.tar.gz': {
    sha256: '2d87cb9ab9924460c700ddc1cbd4e0ea6acd27286acab8b03612e6d013ad5966',
    size: 25_587_161,
  },
  'llama-b9095-bin-macos-arm64.tar.gz': {
    sha256: '90fea82a8e712274adcdc90ceb6c993d959c1c49bbbb77b97584986c9e366bdd',
    size: 8_643_613,
  },
  'llama-b9095-bin-macos-x64.tar.gz': {
    sha256: 'a9e6c3967d2d0d96b5a72a4b5610b14945d8b8448e510a4b3d012a3c7284566f',
    size: 8_685_442,
  },
};

describe('BINARY_RELEASES — the pinned llama.cpp release', () => {
  const entries = Object.entries(BINARY_RELEASES);

  it('pins release b9095', () => {
    expect(PINNED_LLAMACPP_VERSION).toBe('b9095');
  });

  it('covers all 12 known platforms', () => {
    expect(entries.map(([key]) => key).sort()).toEqual(
      [
        'win-x64-cuda12',
        'win-x64-cuda13',
        'win-x64-vulkan',
        'win-x64-cpu',
        'linux-x64-cuda12',
        'linux-x64-vulkan',
        'linux-x64-rocm',
        'linux-x64-cpu',
        'linux-arm64-cpu',
        'linux-arm64-vulkan',
        'darwin-arm64-metal',
        'darwin-x64-cpu',
      ].sort(),
    );
  });

  it.each(entries)('%s pins a real, non-zero SHA-256', (_key, release) => {
    expect(isPinnedSha256(release.archiveSha256)).toBe(true);
  });

  it.each(entries)('%s pins the digest GitHub publishes for its b9095 asset', (_key, release) => {
    const assetName = release.archiveUrl.split('/').pop() ?? '';
    expect(release.archiveUrl).toBe(
      `https://github.com/ggml-org/llama.cpp/releases/download/b9095/${assetName}`,
    );
    expect(B9095_ASSETS[assetName]?.sha256).toBe(release.archiveSha256);
  });

  it('keeps the download cap above the largest pinned asset and below a runaway size', () => {
    const largest = Math.max(...Object.values(B9095_ASSETS).map((asset) => asset.size));
    expect(BINARY_ARCHIVE_MAX_BYTES).toBeGreaterThan(largest);
    expect(BINARY_ARCHIVE_MAX_BYTES).toBeLessThanOrEqual(1024 * 1024 * 1024);
  });

  it('only allows GitHub release hosts for the download and its redirects', () => {
    expect([...BINARY_DOWNLOAD_ALLOWED_HOSTS].sort()).toEqual([
      'github.com',
      'objects.githubusercontent.com',
      'release-assets.githubusercontent.com',
    ]);
  });
});
