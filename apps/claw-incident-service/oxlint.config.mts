import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

export default backendConfig({ testExtra: { 'import/first': 'off' } });
