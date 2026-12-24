import { posix } from 'node:path';

import {
  BUILD_CONFIG_NAME,
  BUILD_OUTPUT_NAME,
  BUILD_OUTPUT_PREFIX,
  BUILD_TOOL,
  OUT_DIR_SETTING,
  OUTPUT_FLAG,
  OUTPUT_LAST_COMMANDS,
  QUOTED_FILE_NAME,
  SHELL_COMMAND_END,
} from '../constants/project-bundle.constants';
import type { BuildOutputs } from '../types/project.types';
import { fileName } from './path-safety.utility';

function clean(path: string): string {
  return posix.normalize(path.replaceAll(/["']/gu, '')).replace(/^\.?\//u, '');
}

/** Files one command writes: `--outfile=app.js`, `-o out.css`, `> x.js`, `cp a.js b.js`. */
function writtenBy(command: string): string[] {
  const words = command.split(/[\s=]+/u).filter((word) => word !== '');
  const flagged = words.flatMap((word, index) => {
    const next = words[index + 1];
    return OUTPUT_FLAG.test(word) && next !== undefined ? [next] : [];
  });
  const last = words.at(-1);
  // `sass a.scss:b.css` names both files in one word.
  return OUTPUT_LAST_COMMANDS.has(words[0] ?? '') && last !== undefined
    ? [...flagged, last.slice(last.lastIndexOf(':') + 1)]
    : flagged;
}

/** What the project's own build makes, read from its commands and bundler configuration. */
export function buildOutputs(
  files: ReadonlyMap<string, string>,
  commands: readonly string[],
): BuildOutputs {
  const written = commands
    .flatMap((command) => command.split(SHELL_COMMAND_END))
    .flatMap((command) => writtenBy(command));
  for (const [path, content] of files) {
    if (BUILD_CONFIG_NAME.test(fileName(path))) {
      written.push(...[...content.matchAll(QUOTED_FILE_NAME)].map((match) => match[1] ?? ''));
      written.push(...[...content.matchAll(OUT_DIR_SETTING)].map((match) => match[1] ?? ''));
    }
  }
  const paths = written.map(clean).filter((path) => path !== '' && path !== '.');
  return {
    hasBuild: commands.some((command) => BUILD_TOOL.test(command)),
    files: new Set(paths.filter((path) => fileName(path).includes('.')).map(fileName)),
    folders: paths.filter((path) => !fileName(path).includes('.')).map((path) => `${path}/`),
  };
}

/** Whether a missing path is something the build makes, so it is not a broken link. */
export function isBuildOutput(
  path: string,
  outputs: BuildOutputs,
  files: ReadonlyMap<string, string>,
): boolean {
  if (outputs.files.has(fileName(path))) {
    return true;
  }
  if (!outputs.hasBuild) {
    return false;
  }
  const target = clean(path);
  const stem = target.replace(/\.[cm]?js$/u, '');
  return (
    BUILD_OUTPUT_PREFIX.test(target) ||
    BUILD_OUTPUT_NAME.test(fileName(target)) ||
    outputs.folders.some((folder) => target.startsWith(folder)) ||
    // Compiled next to its source.
    (stem !== target && ['.ts', '.tsx', '.jsx'].some((extension) => files.has(stem + extension)))
  );
}
