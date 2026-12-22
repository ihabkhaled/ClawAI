import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

// Paths in these files come from sanitized DB records validated by FileSecurityManager
// (magic-byte + ZIP-bomb + AV scanning), or are built inside a job's own temp folder.
const FS_PATHS_CHECKED = [
  'src/common/utilities/file-storage.utility.ts',
  'src/common/utilities/file-validator.utility.ts',
  'src/modules/files/managers/chunked-upload.manager.ts',
  'src/common/utilities/media-process.utility.ts',
  'src/common/utilities/document-text.utility.ts',
  'src/common/utilities/archive-policy.utility.ts',
  'src/common/utilities/seven-zip-extraction.utility.ts',
  'src/common/utilities/zip-extraction.utility.ts',
  // The 7-Zip engine's own sinks, and the repack staging folder (every name through
  // resolveSafeOutputPath).
  'src/common/utilities/seven-zip.utility.ts',
  'src/modules/files/managers/archive-repack.manager.ts',
  // Zips one linked file inside its own temp folder, under a name linkFileName cleaned.
  'src/modules/files/services/link-file.service.ts',
];

export default backendConfig({
  overrides: [
    // `buffer[offset] = byte` with a counter this file owns: a false positive on the engine's
    // per-byte sinks, where a method call per byte stalls the event loop.
    {
      files: ['src/common/utilities/seven-zip.utility.ts'],
      rules: { 'security/detect-object-injection': 'off' },
    },
    { files: FS_PATHS_CHECKED, rules: { 'security/detect-non-literal-fs-filename': 'off' } },
  ],
  // Fixture builders under __tests__/__fixtures__ are test code: only specs import them.
  testFiles: [
    '**/*.spec.ts',
    '**/*.e2e-spec.ts',
    'test/**/*.ts',
    'src/**/__tests__/__fixtures__/**/*.ts',
  ],
  testExtra: { 'security/detect-non-literal-fs-filename': 'off' },
});
