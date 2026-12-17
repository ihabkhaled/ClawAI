// git exports these to every hook. A child that inherits them talks to THIS repository no matter
// which directory it runs in: a test fixture's `git init`, `git config` or `git commit` then lands
// in the real one (2026-12-17: the shared config became bare and a branch got the fixtures' commits).
export const HOOK_GIT_ENV = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_PREFIX',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
];

/** Removes them from `env`, so git finds its repository from the working directory again. */
export function dropHookGitEnv(env = process.env) {
  for (const name of HOOK_GIT_ENV) Reflect.deleteProperty(env, name);
  return env;
}
