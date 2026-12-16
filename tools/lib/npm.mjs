// Spawning npm portably. On Windows `npm` is `npm.cmd`, and Node refuses to
// spawn a .cmd without `shell: true` (CVE-2024-27980), which in turn concatenates
// arguments unescaped (DEP0190). Running npm's own JS entry point with the
// current Node binary needs no shell on any platform.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

function npmCliPath() {
  const candidates = [
    process.env.npm_execpath,
    join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  return candidates.find((path) => path && path.endsWith('.js') && existsSync(path)) ?? null;
}

/**
 * Characters an argument may carry when it reaches cmd.exe through the `npm.cmd` fallback: that shell
 * reads `& | < > ^ % ! ( ) ; , " '` and a space as syntax, so none of them is allowed. (The `related`
 * test run has its own, wider list: it never reaches a shell unless this fallback is used.)
 */
const SHELL_SAFE_ARGUMENT = /^[A-Za-z0-9_@.:=[\]/\\+-]+$/u;

/** Throws a clear error for an argument that is not safe to hand to a shell. */
export function assertShellSafeArgs(args) {
  for (const arg of args) {
    if (!SHELL_SAFE_ARGUMENT.test(arg)) {
      throw new Error(
        `refusing to run npm through a shell with the argument ${JSON.stringify(arg)}: it has a ` +
          'character a shell reads as syntax (one of & | < > ^ % ! ( ) ; , quotes, or a space). ' +
          "npm's own entry point (npm-cli.js) was not found, so no shell-free run is possible; " +
          'install npm next to Node or set npm_execpath.',
      );
    }
  }
}

/**
 * `[command, args, options]` for spawning `npm <args>`. Falls back to the npm
 * shim (with a shell on Windows) only when npm's entry point cannot be found;
 * that shell run refuses any argument a shell could read as syntax.
 */
export function npmInvocation(args, { cli = npmCliPath(), platform = process.platform } = {}) {
  if (cli !== null) return [process.execPath, [cli, ...args], {}];
  const isWindows = platform === 'win32';
  if (isWindows) assertShellSafeArgs(args);
  return [isWindows ? 'npm.cmd' : 'npm', args, { shell: isWindows }];
}
