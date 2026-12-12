// The one place slice:land touches the outside world. Every git, gh, npm, npx and node call goes
// through a runner `(command, args, options) => Promise<{ status, stdout, stderr }>`, so tests pass
// a fake and never reach the network. Everything printed is scrubbed of tokens first.
import { spawn } from 'node:child_process';

const TOKEN_PATTERNS = [
  /\bgh[pousr]_[A-Za-z0-9_]{16,}/gu,
  /\bgithub_pat_[A-Za-z0-9_]{16,}/gu,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/giu,
  /\b(?:authorization|x-github-token)\s*[:=]\s*\S+/giu,
  /(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gu,
  /\bx-access-token:[^\s@]+/gu,
];

const ENV_TOKEN_NAMES = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
];

/** Replace anything token-shaped, and the literal value of any token env var, with `[redacted]`. */
export function scrub(text, env = process.env) {
  let out = String(text ?? '');
  for (const name of ENV_TOKEN_NAMES) {
    const value = env[name];
    if (typeof value === 'string' && value.length >= 8) out = out.split(value).join('[redacted]');
  }
  for (const pattern of TOKEN_PATTERNS) {
    out = out.replace(pattern, (match, scheme) =>
      typeof scheme === 'string' && scheme.startsWith('http')
        ? `${scheme}[redacted]@`
        : '[redacted]',
    );
  }
  return out;
}

const WINDOWS_CMD = new Set(['npm', 'npx']);

function quoteForWindowsShell(arg) {
  return /[\s"&|<>^()%!]/u.test(arg) ? `"${arg.replace(/\\/gu, '\\\\').replace(/"/gu, '\\"')}"` : arg;
}

/**
 * The real runner. `options`: cwd, env, input, onOutput(chunk) for live (scrubbed by the caller)
 * progress. Never rejects on a non-zero exit: callers read `status`.
 */
export function createProcessRunner({ baseEnv = process.env } = {}) {
  return function run(command, args = [], options = {}) {
    return new Promise((resolve) => {
      const env = { ...baseEnv, ...(options.env ?? {}) };
      const shell = process.platform === 'win32' && WINDOWS_CMD.has(command);
      const child = spawn(
        shell ? `${command}.cmd` : command,
        shell ? args.map(quoteForWindowsShell) : args,
        { cwd: options.cwd, env, shell, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
      );
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => {
        stdout += d;
        options.onOutput?.(String(d));
      });
      child.stderr.on('data', (d) => {
        stderr += d;
        options.onOutput?.(String(d));
      });
      child.on('error', (error) =>
        resolve({ status: 127, stdout, stderr: `${stderr}${error.message}` }),
      );
      child.on('close', (code) => resolve({ status: code ?? 1, stdout, stderr }));
      child.stdin.on('error', () => undefined);
      child.stdin.end(options.input ?? '');
    });
  };
}

/** The first `max` non-empty lines of scrubbed text, for failure excerpts. */
export function excerpt(text, max = 30, env = process.env) {
  return scrub(text, env)
    .split(/\r?\n/u)
    .filter((l) => l.trim() !== '')
    .slice(0, max)
    .join('\n');
}
