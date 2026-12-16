// Finds the native TypeScript 7 compiler (the Go binary) and runs it directly.
//
// `typescript7/bin/tsc` is a Node script that only locates this same binary and
// starts it, so going through it costs one more Node start (about 40 ms) on
// every typecheck and build. The binary lives in the platform package that
// `typescript7` lists as an optional dependency (`@typescript/typescript-<os>-<cpu>`);
// we resolve it exactly the way `typescript7/lib/getExePath.js` does and fall
// back to the old `bin/tsc` entry when it cannot be found (an unsupported
// platform, or an install without optional dependencies).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const WINDOWS_LONG_PATH_LIMIT = 248;

/** Absolute path of the native `tsc` executable, or null when it is not installed. */
export function nativeCompilerPath(fromUrl = import.meta.url) {
  try {
    const here = createRequire(fromUrl);
    const typescript7 = here.resolve('typescript7/package.json');
    const platformPackage = `@typescript/typescript-${process.platform}-${process.arch}`;
    const platformJson = createRequire(typescript7).resolve(`${platformPackage}/package.json`);
    let exe = join(dirname(platformJson), 'lib', process.platform === 'win32' ? 'tsc.exe' : 'tsc');
    if (process.platform === 'win32' && exe.length >= WINDOWS_LONG_PATH_LIMIT) {
      exe = `\\\\?\\${exe}`;
    }
    return existsSync(exe) ? exe : null;
  } catch {
    // Not installed: the caller uses the Node entry point instead.
    return null;
  }
}

/** The old way: `typescript7/bin/tsc` run by Node. Used only when no native binary was found. */
function fallbackCommand(fromUrl) {
  const typescript7 = createRequire(fromUrl).resolve('typescript7/package.json');
  return { command: process.execPath, args: [join(dirname(typescript7), 'bin', 'tsc')] };
}

/** `{ command, args, native }`: what to spawn to run the compiler with no extra arguments. */
export function compilerCommand(fromUrl = import.meta.url) {
  const exe = nativeCompilerPath(fromUrl);
  if (exe) return { command: exe, args: [], native: true };
  return { ...fallbackCommand(fromUrl), native: false };
}

/** Runs the compiler and returns its exit code (1 when it was stopped by a signal). */
export function runCompiler(argv, fromUrl = import.meta.url) {
  const { command, args } = compilerCommand(fromUrl);
  const result = spawnSync(command, [...args, ...argv], { stdio: 'inherit' });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

/**
 * Runs the compiler as the last thing this process does. On Linux and macOS
 * (Node 22.15+) the process is replaced by the compiler, so there is no Node
 * left waiting; elsewhere the compiler is a child and the exit code is passed on.
 */
export function execCompiler(argv, fromUrl = import.meta.url) {
  const { command, native } = compilerCommand(fromUrl);
  if (native && process.platform !== 'win32' && typeof process.execve === 'function') {
    try {
      process.execve(command, [command, ...argv], process.env);
    } catch {
      // execve is not available here: run the compiler as a child instead.
    }
  }
  process.exit(runCompiler(argv, fromUrl));
}
