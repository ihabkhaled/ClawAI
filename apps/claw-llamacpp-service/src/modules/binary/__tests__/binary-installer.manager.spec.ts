import { type Mock, vi } from 'vitest';
import { detectPlatform } from '../../../common/utilities';
import { BINARY_RELEASES, PINNED_LLAMACPP_VERSION } from '../constants/binary-releases.constants';
import { BinaryInstallerManager } from '../managers/binary-installer.manager';

vi.mock('../../../common/utilities', async () => ({
  ...(await vi.importActual('../../../common/utilities')),
  detectPlatform: vi.fn(),
}));

const PLATFORM_KEY = 'linux-x64-cpu';
const BINARY_PATH = '/var/lib/claw/llamacpp/bin/llama-server';
const PINNED_SHA = BINARY_RELEASES[PLATFORM_KEY]?.archiveSha256 ?? '';

function activeRow(archiveSha256: string): object {
  return {
    id: 'b1',
    version: PINNED_LLAMACPP_VERSION,
    platform: PLATFORM_KEY,
    binaryPath: BINARY_PATH,
    archiveSha256,
  };
}

describe('BinaryInstallerManager reuse rule', () => {
  let repo: { findActive: Mock; upsertActive: Mock };
  let installer: BinaryInstallerManager;
  let installSpy: Mock;

  beforeEach(() => {
    (detectPlatform as Mock).mockResolvedValue({
      os: 'linux',
      arch: 'x64',
      gpuBackend: 'CPU',
      key: PLATFORM_KEY,
    });
    repo = { findActive: vi.fn(), upsertActive: vi.fn() };
    installer = new BinaryInstallerManager(repo as never);
    (installer as never as { binaryExists: Mock }).binaryExists = vi.fn().mockResolvedValue(true);
    installSpy = vi.fn().mockResolvedValue({
      binaryPath: '/new/llama-server',
      version: PINNED_LLAMACPP_VERSION,
      platform: PLATFORM_KEY,
    });
    (installer as never as { install: Mock }).install = installSpy;
  });

  it.each([
    ['the pinned digest', PINNED_SHA],
    ['the pinned digest in upper case', PINNED_SHA.toUpperCase()],
  ])('reuses the active binary when the stored row holds %s', async (_label, stored) => {
    repo.findActive.mockResolvedValue(activeRow(stored));

    const result = await installer.ensureInstalled();

    expect(result).toEqual({
      binaryPath: BINARY_PATH,
      version: PINNED_LLAMACPP_VERSION,
      platform: PLATFORM_KEY,
    });
    expect(installSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['an empty digest (a pre-ADR-263 install)', ''],
    ['a different digest', 'a'.repeat(64)],
  ])(
    'installs again when the stored row holds %s even on the pinned tag',
    async (_label, stored) => {
      repo.findActive.mockResolvedValue(activeRow(stored));

      const result = await installer.ensureInstalled();

      expect(installSpy).toHaveBeenCalledTimes(1);
      expect(result?.binaryPath).toBe('/new/llama-server');
    },
  );

  it('installs when the row matches but the binary is missing on disk', async () => {
    repo.findActive.mockResolvedValue(activeRow(PINNED_SHA));
    (installer as never as { binaryExists: Mock }).binaryExists = vi.fn().mockResolvedValue(false);

    await installer.ensureInstalled();

    expect(installSpy).toHaveBeenCalledTimes(1);
  });

  it('returns null for a platform with no pinned release', async () => {
    (detectPlatform as Mock).mockResolvedValue({
      os: 'aix',
      arch: 'ppc',
      gpuBackend: 'CPU',
      key: 'aix-ppc',
    });

    await expect(installer.ensureInstalled()).resolves.toBeNull();
    expect(installSpy).not.toHaveBeenCalled();
  });
});
