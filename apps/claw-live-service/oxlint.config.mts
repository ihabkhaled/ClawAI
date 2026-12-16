import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

// Highlight volume adapters: paths are a volume root, fixed folders and checked ids.
// Listed one by one on purpose: a new file that touches a built path has to be added after review.
const FS_PATHS_CHECKED = [
  'src/modules/highlights/retention/adapters/highlight-volume.adapter.ts',
  'src/modules/highlights/retention/__tests__/highlight-volume.spec.ts',
  'src/modules/highlights/analysis/adapters/highlight-analysis-files.adapter.ts',
  'src/modules/highlights/media/adapters/highlight-media-files.adapter.ts',
  'src/modules/highlights/media/__tests__/highlight-media-workspace.spec.ts',
  'src/modules/highlights/media/__tests__/highlight-media-tools.spec.ts',
  'src/modules/highlights/media/__tests__/highlight-media-stages.spec.ts',
  'src/modules/highlights/media/__tests__/highlight-upload-acquire.spec.ts',
  'src/modules/highlights/upload/adapters/highlight-upload-files.adapter.ts',
  'src/modules/highlights/upload/__tests__/highlight-upload-routes.spec.ts',
  'src/modules/highlights/upload/__tests__/highlight-upload-sweeper.spec.ts',
  'src/modules/highlights/upload/__tests__/highlight-upload-ffmpeg.spec.ts',
  'src/modules/highlights/upload/__tests__/highlight-upload-files-mode.spec.ts',
  'src/modules/highlights/upload-check/adapters/highlight-upload-check-files.adapter.ts',
  'src/modules/highlights/upload-check/clients/highlight-clamd.client.ts',
  'src/modules/highlights/upload-check/__tests__/highlight-clamd-client.spec.ts',
  'src/modules/highlights/upload-check/__tests__/highlight-clamd-real.spec.ts',
  'src/modules/highlights/upload-check/__tests__/highlight-upload-check.spec.ts',
  'src/modules/highlights/upload-check/__tests__/highlight-upload-check-loop.spec.ts',
  'src/modules/highlights/upload-check/__tests__/highlight-upload-no-shell.spec.ts',
  'src/modules/highlights/gateway/__tests__/highlight-worker-upload-grants.spec.ts',
  'src/modules/highlights/delivery/adapters/highlight-clip-volume.adapter.ts',
  'src/modules/highlights/delivery/__tests__/highlight-clip-volume.spec.ts',
  'src/modules/highlights/delivery/__tests__/highlight-media-routes.spec.ts',
  'src/modules/highlights/render/adapters/highlight-render-directory.adapter.ts',
  'src/modules/highlights/render/__tests__/highlight-render-ffmpeg.spec.ts',
  'src/modules/highlights/render/__tests__/highlight-render-stage.spec.ts',
  'src/modules/highlights/render/__tests__/support/highlight-render-world.ts',
];

export default backendConfig({
  overrides: [
    { files: FS_PATHS_CHECKED, rules: { 'security/detect-non-literal-fs-filename': 'off' } },
  ],
  testExtra: { 'import/first': 'off' },
});
