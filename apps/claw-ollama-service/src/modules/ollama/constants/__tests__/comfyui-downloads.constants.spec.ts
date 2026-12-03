import { describe, expect, it } from 'vitest';
import { ComfyUIModelType } from '../../../../common/enums';
import {
  getComfyUIDownloadDescriptor,
  isComfyUIDownloadUrlAllowed,
  isComfyUIEntryDownloadable,
  listComfyUIDownloadKeys,
} from '../comfyui-downloads.constants';
import { CATALOG_ENTRIES } from '../catalog-entries.constants';

describe('comfyui-downloads registry', () => {
  it('exposes a descriptor for every IMAGE_GENERATION COMFYUI catalog entry', () => {
    const imageEntries = CATALOG_ENTRIES.filter(
      (entry) => entry.runtime === 'COMFYUI' && entry.category === 'IMAGE_GENERATION',
    );
    expect(imageEntries.length).toBeGreaterThanOrEqual(5);
    for (const entry of imageEntries) {
      expect(isComfyUIEntryDownloadable(entry.name, entry.tag)).toBe(true);
    }
  });

  it('returns undefined for an unknown catalog key', () => {
    expect(getComfyUIDownloadDescriptor('nope', 'nope')).toBeUndefined();
  });

  it('uses huggingface.co resolve URLs that include the filename', () => {
    for (const key of listComfyUIDownloadKeys()) {
      const [name, ...tagParts] = key.split(':');
      const tag = tagParts.join(':') || 'latest';
      const descriptor = getComfyUIDownloadDescriptor(name as string, tag);
      expect(descriptor).toBeDefined();
      if (descriptor === undefined) {
        return;
      }
      expect(descriptor.url).toMatch(/^https:\/\/huggingface\.co\//);
      expect(descriptor.url.endsWith(descriptor.filename)).toBe(true);
      expect(Object.values(ComfyUIModelType)).toContain(descriptor.modelType);
    }
  });

  it('pins every entry to a full commit revision, never a moving branch', () => {
    for (const key of listComfyUIDownloadKeys()) {
      const [name, ...tagParts] = key.split(':');
      const descriptor = getComfyUIDownloadDescriptor(name as string, tagParts.join(':'));
      expect(descriptor?.url).toMatch(/\/resolve\/[0-9a-f]{40}\/[^/]+$/);
      expect(descriptor?.url).not.toMatch(/\/resolve\/(main|master)\//);
    }
  });

  it('carries a sha256 and a size for every entry, and no two entries share a file hash', () => {
    const hashes = new Set<string>();
    for (const key of listComfyUIDownloadKeys()) {
      const [name, ...tagParts] = key.split(':');
      const descriptor = getComfyUIDownloadDescriptor(name as string, tagParts.join(':'));
      expect(descriptor?.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(Number.isSafeInteger(descriptor?.sizeBytes)).toBe(true);
      expect(descriptor?.sizeBytes).toBeGreaterThan(1_000_000);
      hashes.add(descriptor?.sha256 ?? '');
    }
    expect(hashes.size).toBe(listComfyUIDownloadKeys().length);
  });
});

describe('isComfyUIDownloadUrlAllowed', () => {
  it.each([
    'https://huggingface.co/stabilityai/sdxl-turbo/resolve/abc/x.safetensors',
    'https://us.aws.cdn.hf.co/xet-bridge-us/64bf/abcd?X-Xet-Cas-Uid=public',
    'https://cdn-lfs.huggingface.co/repos/aa/bb/cc',
    'https://cas-bridge.xethub.hf.co/xet-bridge-us/aa/bb',
  ])('accepts a Hugging Face host: %s', (url) => {
    expect(isComfyUIDownloadUrlAllowed(new URL(url))).toBe(true);
  });

  it.each([
    'http://huggingface.co/a/b',
    'https://huggingface.co.evil.test/a/b',
    'https://evilhuggingface.co/a/b',
    'https://evil-hf.co/a/b',
    'https://hf.co.evil.test/a',
    'https://user:pw@huggingface.co/a',
    'https://127.0.0.1/a',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost/a',
    'ftp://huggingface.co/a',
  ])('refuses anything else: %s', (url) => {
    expect(isComfyUIDownloadUrlAllowed(new URL(url))).toBe(false);
  });
});
