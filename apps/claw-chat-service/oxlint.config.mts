import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

// package.json is "type": "module": dist/*.js is ESM, and CommonJS globals do not exist there.
// `__dirname` in main.ts crash-looped the prod rollout after the NestJS 12 / ESM switch.
// Specs run as CommonJS-compatible code where __dirname is real, so the ban is off there.
export default backendConfig({
  overrides: [
    {
      files: ['src/**/*.ts', 'test/**/*.ts'],
      rules: {
        'no-restricted-globals': [
          'error',
          { name: '__dirname', message: 'ESM has no __dirname — use import.meta.dirname.' },
          { name: '__filename', message: 'ESM has no __filename — use import.meta.filename.' },
        ],
      },
    },
  ],
  testExtra: { 'no-restricted-globals': 'off' },
});
