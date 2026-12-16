import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

export default backendConfig({
  layers: { moduleLike: ['module'], repository: false, manager: false },
});
