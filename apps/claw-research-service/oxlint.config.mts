import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

// HTML scrapers and content-safety patterns use audited regexes with bounded input length and timeouts.
const REGEX_AUDITED = [
  'src/common/constants/content-safety.constants.ts',
  'src/modules/scrape/adapters/article.extractor.ts',
  'src/modules/scrape/adapters/docs.extractor.ts',
  'src/modules/scrape/adapters/table.extractor.ts',
  'src/modules/search/adapters/searxng.adapter.ts',
];

export default backendConfig({
  overrides: [
    {
      files: REGEX_AUDITED,
      rules: { 'security/detect-non-literal-regexp': 'off', 'security/detect-unsafe-regex': 'off' },
    },
  ],
  layers: { utility: false },
  testExtra: { 'security/detect-non-literal-regexp': 'off', 'security/detect-unsafe-regex': 'off' },
});
