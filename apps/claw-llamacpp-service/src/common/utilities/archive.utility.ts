import * as fs from 'node:fs';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';

const logger = new Logger('Archive');

export async function extractArchive(archivePath: string, destDir: string): Promise<void> {
  logger.log(`extractArchive: ${archivePath} → ${destDir}`);
  await fs.promises.mkdir(destDir, { recursive: true });
  const lower = archivePath.toLowerCase();
  if (lower.endsWith('.zip')) {
    await extractZip(archivePath, destDir);
    return;
  }
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.tar')) {
    await extractTar(archivePath, destDir);
    return;
  }
  logger.error(`extractArchive: unsupported archive type ${path.extname(archivePath)}`);
  throw new Error(`Unsupported archive: ${archivePath}`);
}

// The extractors load on first use, not at start-up. They are dynamic imports because this
// service is an ES module ("type": "module"), where `require` does not exist: a CommonJS
// load of tar here threw "require is not defined" on every llama.cpp binary install
// (seen 2026-11-29 on the dev stack; the Vitest runtime defines `require`, so no spec saw it).
async function extractTar(archivePath: string, destDir: string): Promise<void> {
  const tar = await import('tar');
  await tar.extract({ file: archivePath, cwd: destDir, strip: 1 });
}

async function extractZip(archivePath: string, destDir: string): Promise<void> {
  const { default: StreamZip } = await import('node-stream-zip');
  const zip = new StreamZip.async({ file: archivePath });
  try {
    await zip.extract(null, destDir);
  } finally {
    await zip.close();
  }
}
