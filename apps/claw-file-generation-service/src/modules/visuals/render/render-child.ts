/* oxlint-disable security/detect-non-literal-fs-filename -- font directories are our own constants */
/**
 * The render process. Typst and resvg are synchronous native code, so they run here, where a
 * timeout can kill them. Self-contained on purpose (no local imports), and it gets no secrets.
 */
import { existsSync } from 'node:fs';

import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';

import type { RenderReply, RenderRequest } from '../types/visual.types';

function isFlat(pixels: Buffer): boolean {
  for (let index = 4; index < pixels.length; index += 4) {
    if (pixels.readUInt32LE(index) !== pixels.readUInt32LE(0)) {
      return false;
    }
  }
  return true;
}

async function render(request: RenderRequest): Promise<RenderReply> {
  const fontPaths = request.fontDirectories.filter((directory) => existsSync(directory));
  const compiler = NodeCompiler.create({ workspace: request.workspace, fontArgs: [{ fontPaths }] });
  const source = { mainFileContent: request.source };
  const files = new Map<string, Uint8Array>();
  let flatPng = false;
  for (const format of request.formats) {
    if (String(format) === 'svg') {
      files.set(format, Buffer.from(compiler.plainSvg(source), 'utf8'));
    } else if (String(format) === 'pdf') {
      files.set(format, compiler.pdf(source));
    } else {
      const { Resvg } = await import('@resvg/resvg-js');
      const image = new Resvg(compiler.plainSvg(source), {
        fitTo: { mode: 'zoom', value: request.pngScale },
        // Glyphs are already outlines: the rasteriser reads no font and no file.
        font: { loadSystemFonts: false },
      }).render();
      flatPng = isFlat(image.pixels);
      files.set(format, image.asPng());
    }
  }
  return { ok: true, files: Object.fromEntries(files), flatPng };
}

process.once('message', (request: RenderRequest) => {
  void render(request)
    // The diagnostics quote the user's words, so they stay here.
    .catch((): RenderReply => ({ ok: false }))
    .then((reply) => process.send?.(reply, () => process.exit(0)));
});
