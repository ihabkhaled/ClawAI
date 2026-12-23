import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

// Files whose every path is made by the worker itself (mkdtemp + an index + a format from a closed
// enum) or checked before use (verify-outputs). No user or model text ever names a path. A new
// engine adds its files here only if the same holds.
const FS_PATHS_CHECKED = [
  'src/core/scratch/job-scratch.utility.ts',
  'src/core/jobs/verify-outputs.utility.ts',
  'src/core/jobs/child-executor.ts',
  'src/core/process/kill-tree.utility.ts',
  'src/core/testing/job.fixture.ts',
  'src/engines/archive/**/*.ts',
  'src/engines/audio/audio-encode.utility.ts',
  'src/engines/audio/subtitle-job.utility.ts',
  'src/engines/data/utilities/io.utility.ts',
  'src/engines/image/image-files.utility.ts',
  'src/engines/ocr/__tests__/fake-tools.ts',
  'src/engines/ocr/ocr-image.utility.ts',
  'src/engines/ocr/ocr-recognize.utility.ts',
  'src/engines/ocr/ocr-write.utility.ts',
  'src/engines/pdf/*.ts',
  'src/engines/video/utilities/video-files.utility.ts',
];

export default backendConfig({
  overrides: [
    { files: FS_PATHS_CHECKED, rules: { 'security/detect-non-literal-fs-filename': 'off' } },
  ],
  testExtra: { 'import/first': 'off', 'security/detect-non-literal-fs-filename': 'off' },
});
