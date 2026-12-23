// Fallback mode: routing-service's own keyword detector, read from source, no
// model and no network. It only decides file or no file.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export async function load() {
  const { createJiti } = await import('jiti');
  const jiti = createJiti(import.meta.url, {
    alias: {
      '@claw/shared-utilities': path.join(repo, 'packages/shared-utilities/src/index.ts'),
      '@claw/shared-types': path.join(repo, 'packages/shared-types/src/index.ts'),
    },
  });
  const { detectFileIntent } = await jiti.import(
    path.join(
      repo,
      'apps/claw-routing-service/src/modules/routing/utilities/file-intent.utility.ts',
    ),
  );
  return ({ request }) => ({
    action: detectFileIntent(request).isFileRequest ? 'file' : 'no_file',
  });
}
