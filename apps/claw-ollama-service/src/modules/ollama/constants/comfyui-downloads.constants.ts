import { ComfyUIModelType } from '../../../common/enums';
import { COMFYUI_CDN_HOST_SUFFIXES } from './comfyui.constants';
import type { ComfyUIDownloadDescriptor } from '../types/comfyui.types';

// Registry mapping (catalog entry `name:tag` → ComfyUI download recipe).
// Updating an existing IMAGE_GENERATION catalog entry? Update this map in the
// same commit so the ComfyUI runtime adapter knows how to actually fetch the
// weights. Catalog entries without an entry here are downloadable=false.
//
// Every entry is PINNED (ADR-261, supply-chain integrity):
//   - `url` names a full 40-hex commit revision (`/resolve/<commit>/<file>`),
//     never `main`, so the bytes behind it cannot change under us;
//   - `sha256` is the Hugging Face LFS object id of that file and `sizeBytes`
//     its LFS size, both read from
//     `GET https://huggingface.co/api/models/<repo>/tree/<commit>?recursive=true`
//     and confirmed against the `X-Linked-ETag` / `X-Linked-Size` headers of a
//     HEAD on the resolve URL (2026-12-03). The adapter streams the download
//     through SHA-256 and refuses (and deletes) a file that does not match.
//   - NEVER type a hash from memory. A new entry without a verified hash is not
//     added: the adapter refuses an entry whose `sha256` is not 64 lowercase hex.
//
// All URLs MUST also be:
//   - Direct download links, publicly accessible (no token — gated repos must be replaced)
//   - .safetensors (a data format) or another format ComfyUI auto-loads
//   - On a Hugging Face host (see isComfyUIDownloadUrlAllowed)
//
// To move an entry to a newer revision: re-read the tree for the new commit,
// change `url`, `sha256` and `sizeBytes` together, and re-verify the HEAD headers.
const COMFYUI_DOWNLOAD_REGISTRY = new Map<string, ComfyUIDownloadDescriptor>([
  [
    'sdxl-base:1.0',
    {
      url: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/resolve/462165984030d82259a11f4367a4eed129e94a7b/sd_xl_base_1.0.safetensors',
      sha256: '31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b',
      sizeBytes: 6938078334,
      filename: 'sd_xl_base_1.0.safetensors',
      modelType: ComfyUIModelType.CHECKPOINTS,
    },
  ],
  [
    'sdxl-turbo:latest',
    {
      url: 'https://huggingface.co/stabilityai/sdxl-turbo/resolve/71153311d3dbb46851df1931d3ca6e939de83304/sd_xl_turbo_1.0_fp16.safetensors',
      sha256: 'e869ac7d6942cb327d68d5ed83a40447aadf20e0c3358d98b2cc9e270db0da26',
      sizeBytes: 6938081905,
      filename: 'sd_xl_turbo_1.0_fp16.safetensors',
      modelType: ComfyUIModelType.CHECKPOINTS,
    },
  ],
  [
    'sd-1.5:latest',
    {
      url: 'https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5/resolve/451f4fe16113bff5a5d2269ed5ad43b0592e9a14/v1-5-pruned-emaonly.safetensors',
      sha256: '6ce0161689b3853acaa03779ec93eafe75a02f4ced659bee03f50797806fa2fa',
      sizeBytes: 4265146304,
      filename: 'v1-5-pruned-emaonly.safetensors',
      modelType: ComfyUIModelType.CHECKPOINTS,
    },
  ],
  [
    'sd-3.5-large:latest',
    {
      // The official stabilityai/stable-diffusion-3.5-large repo is gated
      // (requires HF login + license acceptance) — un-tokened HEAD/GET
      // returns 401. Comfy-Org repacks the same weights as a single
      // FP8 safetensors that's ungated and ComfyUI-ready.
      url: 'https://huggingface.co/Comfy-Org/stable-diffusion-3.5/resolve/934251d1e6168bcb45a069abc5bd5cdd5f8fea00/sd3.5_large_fp8_scaled.safetensors',
      sha256: '5ad94d6f951556b1ab6b75930fd4effbafaf3130fe9df440e7f2d05a220dd1be',
      sizeBytes: 14934922866,
      filename: 'sd3.5_large_fp8_scaled.safetensors',
      modelType: ComfyUIModelType.CHECKPOINTS,
    },
  ],
  [
    'flux.1-schnell:latest',
    {
      // FLUX.1 Schnell ships as a single combined safetensors that ComfyUI
      // loads via CheckpointLoaderSimple (no separate clip/vae download).
      url: 'https://huggingface.co/Comfy-Org/Flux-1-Schnell/resolve/d31e04067066d92c55ece2b01748dcc337725d7a/flux1-schnell-fp8.safetensors',
      sha256: 'ead426278b49030e9da5df862994f25ce94ab2ee4df38b556ddddb3db093bf72',
      sizeBytes: 17236328572,
      filename: 'flux1-schnell-fp8.safetensors',
      modelType: ComfyUIModelType.CHECKPOINTS,
    },
  ],
]);

/**
 * Every host this registry can ever download weights from.
 *
 * An explicit compile-time declaration for the SSRF guard: the download URLs
 * are literals in THIS file, so the set is fixed at build time and cannot be
 * steered by a catalog row, a request or an operator setting. Derived from the
 * registry itself so a new entry's host cannot drift from its allowlist entry.
 */
export const COMFYUI_DOWNLOAD_HOSTS: ReadonlySet<string> = new Set(
  [...COMFYUI_DOWNLOAD_REGISTRY.values()].map((descriptor) => new URL(descriptor.url).host),
);

/**
 * Whether the download may touch this URL: the first request and EVERY redirect hop.
 *
 * Hugging Face answers `/resolve/<commit>/<file>` with a redirect to its CDN (observed on
 * 2026-12-03: `us.aws.cdn.hf.co`; earlier names were `cdn-lfs*.huggingface.co` and
 * `cas-bridge.xethub.hf.co`), so a redirect cannot simply be refused. The target must be
 * `https`, carry no credentials, use the default port, and be either a registry host or a
 * subdomain of a Hugging Face domain. Anything else (another site, a bare IP, `localhost`, a
 * look-alike such as `huggingface.co.evil.test`) is refused. A wrong host name is a refused
 * install; a right one still has to produce the pinned SHA-256.
 */
export function isComfyUIDownloadUrlAllowed(url: URL): boolean {
  const plainHttps =
    url.protocol === 'https:' && url.username === '' && url.password === '' && url.port === '';
  const onHuggingFace =
    COMFYUI_DOWNLOAD_HOSTS.has(url.host) ||
    COMFYUI_CDN_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix));
  return plainHttps && onHuggingFace;
}

export function getComfyUIDownloadDescriptor(
  catalogName: string,
  catalogTag: string,
): ComfyUIDownloadDescriptor | undefined {
  return COMFYUI_DOWNLOAD_REGISTRY.get(`${catalogName}:${catalogTag}`);
}

export function isComfyUIEntryDownloadable(catalogName: string, catalogTag: string): boolean {
  return COMFYUI_DOWNLOAD_REGISTRY.has(`${catalogName}:${catalogTag}`);
}

export function listComfyUIDownloadKeys(): string[] {
  return [...COMFYUI_DOWNLOAD_REGISTRY.keys()];
}
