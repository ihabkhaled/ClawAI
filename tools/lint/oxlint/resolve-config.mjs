// Which rules a workspace's Oxlint config switches on for one file. Oxlint has no command that answers this
// per file, so the config is read and its overrides are applied in order, the way Oxlint applies them.
import { readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { pathToFileURL } from 'node:url';

import { parseJsonc } from './jsonc.mjs';
import { ruleIdOf } from './rule-ids.mjs';
import { findOxlintConfig } from './run.mjs';

// Oxlint configures these under the react plugin but reports them as react-hooks.
const REACT_HOOKS_RULES = new Set(['rules-of-hooks', 'exhaustive-deps']);

/** The parsed Oxlint config a directory uses. */
export async function loadOxlintConfig(absDir) {
  const file = findOxlintConfig(absDir);
  if (file === null) throw new Error(`no Oxlint config for ${absDir}`);
  if (/\.jsonc?$/u.test(file)) return parseJsonc(readFileSync(file, 'utf8'));
  return (await import(pathToFileURL(file).href)).default;
}

/** The rule id of a config key: `typescript/no-explicit-any` -> `@typescript-eslint/no-explicit-any`. */
export function ruleIdOfConfigKey(key) {
  const slash = key.lastIndexOf('/');
  if (slash < 0) return ruleIdOf(`eslint(${key})`);
  const [scope, rule] = [key.slice(0, slash), key.slice(slash + 1)];
  if (scope === 'react' && REACT_HOOKS_RULES.has(rule)) return `react-hooks/${rule}`;
  return ruleIdOf(`${scope}(${rule})`);
}

const isOff = (setting) => ['off', 'allow', 0].includes([setting].flat()[0]);

/** `Map(rule id -> options[])` for the rules that are on at `path` (relative to the workspace). */
export function enabledRules(config, path) {
  const settings = new Map(Object.entries(config.rules ?? {}));
  for (const { files, excludeFiles = [], rules = {} } of config.overrides ?? []) {
    const matches = (globs) => globs.some((glob) => matchesGlob(path, glob));
    if (!matches(files) || matches(excludeFiles)) continue;
    for (const [key, setting] of Object.entries(rules)) settings.set(key, setting);
  }
  const enabled = new Map();
  for (const [key, setting] of settings) {
    if (!isOff(setting)) enabled.set(ruleIdOfConfigKey(key), [setting].flat().slice(1));
  }
  return enabled;
}
