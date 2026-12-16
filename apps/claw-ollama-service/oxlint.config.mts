import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

// HTML scrapers in these files use audited regexes with bounded input length and timeouts to mitigate
// ReDoS. The lint rule is over-aggressive for them.
const REGEX_AUDITED = [
  'src/modules/ollama/constants/discovery.constants.ts',
  'src/modules/ollama/managers/ollama-library-discovery.manager.ts',
  'src/modules/ollama/utilities/catalog-reference.utility.ts',
  'src/modules/ollama/utilities/search-browser-classifier.utility.ts',
];

export default backendConfig({
  overrides: [{ files: REGEX_AUDITED, rules: { 'security/detect-unsafe-regex': 'off' } }],
  testExtra: { 'security/detect-unsafe-regex': 'off', 'import/first': 'off' },
});
