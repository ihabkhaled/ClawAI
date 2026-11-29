import {
  containsCommandSubstitution,
  containsPipedShell,
} from '../utilities/terminal-shape.utility';
import {
  SANDBOX_DOWNLOAD_COMMAND_CURL,
  SANDBOX_DOWNLOAD_COMMAND_WGET,
} from './terminal-shape.constants';
import type { BannedPattern } from '../types/sandbox.types';

export const SANDBOX_DEFAULT_WALL_CLOCK_MS = 5_000;
export const SANDBOX_HEAP_MB = 128;
export const SANDBOX_CODE_RANGE_MB = 64;

export const BANNED_FS_PATH_PATTERNS: ReadonlyArray<RegExp> = [
  /\.\.[\\/]/,
  /\/etc\//,
  /\/sys\//,
  /\/proc\//,
  /\/boot\//,
  /C:[\\/]Windows/i,
  /C:[\\/]Program Files/i,
  /\.ssh[\\/]/,
  /\.aws[\\/]/,
  /\/\.env\b/,
];

// A listing's steps are user text up to the request body limit, so every entry must run in
// linear time. The three that would backtrack (`$(`, curl, wget) are forward scans carrying the
// source of the pattern they replaced, which is what a finding prints.
export const BANNED_TERMINAL_PATTERNS: ReadonlyArray<BannedPattern> = [
  /;\s*rm\s+-rf/,
  { source: String.raw`\$\([^)]+\)`, test: containsCommandSubstitution },
  /`[^`]+`/,
  /\|\s*sh\b/,
  {
    source: String.raw`curl[^|]*\|\s*(sh|bash|zsh)`,
    test: (text) => containsPipedShell(text, SANDBOX_DOWNLOAD_COMMAND_CURL),
  },
  {
    source: String.raw`wget[^|]*\|\s*(sh|bash|zsh)`,
    test: (text) => containsPipedShell(text, SANDBOX_DOWNLOAD_COMMAND_WGET),
  },
];

export const BANNED_BROWSER_DOMAINS: ReadonlyArray<RegExp> = [
  /accounts\.google\.com/i,
  /login\.microsoftonline\.com/i,
  /login\.live\.com/i,
  /banking|bank/i,
];
