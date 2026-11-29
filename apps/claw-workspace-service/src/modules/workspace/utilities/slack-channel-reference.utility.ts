import {
  SLACK_REFERENCE_CLOSER,
  SLACK_REFERENCE_OPENER,
  SLACK_REFERENCE_SEPARATOR,
} from '../../../common/constants/workspace.constants';

const CODE_ZERO = 0x30;
const CODE_NINE = 0x39;
const CODE_UPPER_A = 0x41;
const CODE_UPPER_Z = 0x5a;

/** `[A-Z0-9]`, tested on a UTF-16 code (NaN past the end is in no class). */
function isChannelIdCode(code: number): boolean {
  return (code >= CODE_ZERO && code <= CODE_NINE) || (code >= CODE_UPPER_A && code <= CODE_UPPER_Z);
}

/** The index after the run of channel id characters that starts at `from`. */
function channelIdEnd(content: string, from: number): number {
  let index = from;
  while (isChannelIdCode(content.charCodeAt(index))) index += 1;
  return index;
}

/**
 * Every Slack channel reference in `content`, in order: `<#`, one or more
 * `[A-Z0-9]`, `|`, one or more characters that are not `>`, then `>` (as in
 * `<#C024BE91L|general>`). The same list as
 * `[...content.matchAll(/<#[A-Z0-9]+\|[^>]+>/g)].map((match) => match[0])`.
 *
 * Slack message text is written by anyone in the workspace. With the pattern,
 * every `<#A|` that was never closed rescanned the rest of the text (65,536
 * characters of it took 0.3 seconds on the service's only thread). The first `>`
 * after a `|` is the same for every opener before it, so it is searched for once,
 * and once there is none no later opener can have one.
 */
export function findSlackChannelReferences(content: string): string[] {
  const references: string[] = [];
  let from = 0;
  for (;;) {
    const start = content.indexOf(SLACK_REFERENCE_OPENER, from);
    if (start === -1) return references;
    const idStart = start + SLACK_REFERENCE_OPENER.length;
    const idEnd = channelIdEnd(content, idStart);
    if (idEnd === idStart || !content.startsWith(SLACK_REFERENCE_SEPARATOR, idEnd)) {
      from = start + 1;
      continue;
    }
    const closer = content.indexOf(
      SLACK_REFERENCE_CLOSER,
      idEnd + SLACK_REFERENCE_SEPARATOR.length,
    );
    if (closer === -1) return references;
    if (closer === idEnd + SLACK_REFERENCE_SEPARATOR.length) {
      // `<#A|>` has nothing between the bar and the `>`: this opener fails, the next may not.
      from = start + 1;
      continue;
    }
    references.push(content.slice(start, closer + SLACK_REFERENCE_CLOSER.length));
    from = closer + SLACK_REFERENCE_CLOSER.length;
  }
}
