/**
 * Values for the linear terminal-shape checks in `terminal-shape.utility.ts`.
 * Each mirrors a part of the pattern the check replaced.
 */

/** `\$\(`: what opens a command substitution. */
export const SANDBOX_COMMAND_SUBSTITUTION_OPENER = '$(';

/** `)`: what closes it. */
export const SANDBOX_COMMAND_SUBSTITUTION_CLOSER = ')';

/** `\|`: a pipe. */
export const SANDBOX_PIPE = '|';

/** `(sh|bash|zsh)`: the shells a download piped into them would run. */
export const SANDBOX_PIPED_SHELL_NAMES: readonly string[] = ['sh', 'bash', 'zsh'];

/** `\s`, one character at a time, so it can never backtrack. */
export const SANDBOX_WHITESPACE_CHARACTER = /\s/;

/** The downloaders `curl[^|]*\|\s*(sh|bash|zsh)` and `wget[^|]*\|\s*(sh|bash|zsh)` look for. */
export const SANDBOX_DOWNLOAD_COMMAND_CURL = 'curl';
export const SANDBOX_DOWNLOAD_COMMAND_WGET = 'wget';
