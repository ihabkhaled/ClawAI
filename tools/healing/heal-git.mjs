// The only git the runner starts: `archive` (committed code of the coding agent, for the container) and
// `diff --no-index` (the patch). Neither writes to a repository, and nothing an agent wrote is ever a repository.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative } from 'node:path';

const GIT_ENV = /^(?:PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP)$/iu;
const NOTHING = process.platform === 'win32' ? 'NUL' : '/dev/null';

export function gitEnvironment(env) {
  return {
    ...Object.fromEntries(Object.entries(env).filter(([name]) => GIT_ENV.test(name))),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: NOTHING,
    GIT_ATTR_NOSYSTEM: '1',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: '',
    GIT_TERMINAL_PROMPT: '0',
  };
}

const isInside = (folder, path) => {
  const from = relative(folder, path);
  return from === '' || (!from.startsWith('..') && !isAbsolute(from));
};

/** An absolute git from PATH, never one lying in the folder being worked on. */
export function findGit(avoid, env = process.env) {
  const name = process.platform === 'win32' ? 'git.exe' : 'git';
  const found = String(env.PATH ?? env.Path ?? '')
    .split(delimiter)
    .filter((folder) => isAbsolute(folder) && !isInside(avoid, folder))
    .map((folder) => join(folder, name))
    .find((path) => existsSync(path));
  if (found === undefined) throw new Error('git was not found on PATH');
  return found;
}

// Old release packages are committed there: a gigabyte that no run needs.
const LEFT_OUT = ':(exclude)builds';

/** The committed files of `HEAD` as a tar. Uncommitted and ignored files never leave the folder. */
export function archiveHead(workspace, extra = []) {
  const run = spawnSync(
    findGit(workspace),
    [
      '-c',
      'core.autocrlf=false',
      '-c',
      'core.eol=lf',
      '-c',
      'core.fsmonitor=false',
      'archive',
      '--format=tar',
      ...extra,
      'HEAD',
      '--',
      '.',
      LEFT_OUT,
    ],
    {
      cwd: workspace,
      env: gitEnvironment(process.env),
      maxBuffer: 400 * 1024 * 1024,
      windowsHide: true,
    },
  );
  if (run.status !== 0)
    throw new Error('git archive failed: is the coding agent folder a repository?');
  return run.stdout;
}
