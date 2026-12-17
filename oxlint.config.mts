import { rootConfig } from './tools/lint/oxlint/backend.config.mjs';

// Used from the repository root (lint-staged runs `oxlint` here). Every workspace has its own
// oxlint.config.mts, which wins for the files below it; this one covers everything else and carries
// the options that only the root config may set (type-aware linting).
export default rootConfig();
