import {
  SANDBOX_COMMAND_SUBSTITUTION_CLOSER,
  SANDBOX_COMMAND_SUBSTITUTION_OPENER,
  SANDBOX_PIPE,
  SANDBOX_PIPED_SHELL_NAMES,
  SANDBOX_WHITESPACE_CHARACTER,
} from '../constants/terminal-shape.constants';

/**
 * Whether `text` holds a command substitution, `$(`, at least one character that
 * is not `)`, then `)`: the same answer as `/\$\([^)]+\)/.test(text)`.
 *
 * A listing's steps are user text up to the request body limit. With the pattern,
 * every `$(` that is never closed rescanned the rest of the text, so a string of
 * `$(` cost the square of its length. Every `$(` before the same `)` reaches that
 * `)` alike, so it is searched for once.
 */
export function containsCommandSubstitution(text: string): boolean {
  let from = 0;
  for (;;) {
    const opener = text.indexOf(SANDBOX_COMMAND_SUBSTITUTION_OPENER, from);
    if (opener === -1) return false;
    const contentStart = opener + SANDBOX_COMMAND_SUBSTITUTION_OPENER.length;
    const closer = text.indexOf(SANDBOX_COMMAND_SUBSTITUTION_CLOSER, contentStart);
    if (closer === -1) return false;
    if (closer > contentStart) return true;
    // `$()`: empty, so this opener fails; the next one may still close.
    from = opener + 1;
  }
}

/**
 * Whether `text` pipes a download into a shell: `command`, any run of characters
 * but `|`, a `|`, optional whitespace, then `sh`, `bash` or `zsh`. The same answer
 * as `/command[^|]*\|\s*(sh|bash|zsh)/.test(text)`.
 *
 * Every `command` before the same `|` reaches that `|` alike and so answers alike:
 * the first `|` after one is looked at once, and the search goes on after it.
 */
export function containsPipedShell(text: string, command: string): boolean {
  let from = 0;
  for (;;) {
    const start = text.indexOf(command, from);
    if (start === -1) return false;
    const pipe = text.indexOf(SANDBOX_PIPE, start + command.length);
    if (pipe === -1) return false;
    if (shellFollows(text, pipe + SANDBOX_PIPE.length)) return true;
    from = pipe + SANDBOX_PIPE.length;
  }
}

/** `\s*(sh|bash|zsh)` at `from`. */
function shellFollows(text: string, from: number): boolean {
  let index = from;
  while (index < text.length && SANDBOX_WHITESPACE_CHARACTER.test(text.charAt(index))) index += 1;
  return SANDBOX_PIPED_SHELL_NAMES.some((shell) => text.startsWith(shell, index));
}
