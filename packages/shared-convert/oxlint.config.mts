import { packageConfig } from '../../tools/lint/oxlint/backend.config.mjs';

export default packageConfig({
  overrides: [
    {
      // Every path is made by the caller of the frame: an index plus a format from a closed enum.
      files: ['src/protocol/frame.utility.ts'],
      rules: { 'security/detect-non-literal-fs-filename': 'off' },
    },
  ],
});
