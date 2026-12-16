import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

// Paths in these files come from resolveSafePath() and binary-fingerprint validation. Regexes come
// from audited platform-asset patterns. Static analysis cannot follow the runtime gates.
const RUNTIME_VALIDATED = [
  'src/common/utilities/archive.utility.ts',
  'src/common/utilities/dri.utility.ts',
  'src/common/utilities/sha256.utility.ts',
  'src/modules/binary/managers/binary-installer.manager.ts',
  'src/modules/catalog/managers/catalog-refresh.manager.ts',
  'src/modules/models-lifecycle/managers/llama-server-launcher.manager.ts',
  'src/modules/pull-jobs/managers/pull-job-runner.manager.ts',
];

export default backendConfig({
  overrides: [
    {
      files: RUNTIME_VALIDATED,
      rules: {
        'security/detect-non-literal-fs-filename': 'off',
        'security/detect-non-literal-regexp': 'off',
      },
    },
  ],
  testExtra: {
    'security/detect-non-literal-fs-filename': 'off',
    'security/detect-non-literal-regexp': 'off',
    'security/detect-unsafe-regex': 'off',
    'import/first': 'off',
  },
});
