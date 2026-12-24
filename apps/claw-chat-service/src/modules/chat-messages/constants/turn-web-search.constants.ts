import { ResearchMode } from '../../../common/enums/research-mode.enum';

/** The research modes a user picks by hand: a search asked for, not one the platform decided on. */
export const PICKED_SEARCH_MODES: ReadonlySet<string> = new Set([
  ResearchMode.SEARCH,
  ResearchMode.SEARCH_FETCH,
  ResearchMode.SEARCH_EXTRACT,
]);

// invariant(wire): quoted and code spans in a connected-app request name the user's own things.
export const PRIVATE_SPAN_PATTERN = /`[^`]*`|"[^"]*"|“[^”]*”|«[^»]*»/gu;

// invariant(wire): the shapes of a private name: a path or owner/repo, snake_case, #12, a mention or e-mail, a file
// name, a ticket key (ABC-12) and a slug that carries a number (my-repo-1224).
export const PRIVATE_NAME_PATTERN =
  /[/\\_#@]|[\p{L}\p{N}]\.\p{L}|\b\p{Lu}[\p{Lu}\p{N}]+-\p{N}+|\p{L}-[\p{L}\p{N}-]*\p{N}/u;

// invariant(wire): fewer words than this say nothing worth a paid search.
export const SEARCH_QUERY_MIN_WORDS = 2;

export const TOOL_HONESTY_NOTE =
  'Say that you ran code, searched the web or used a tool only when its result is part of this reply. If you have no ' +
  'code execution tool in this request, you cannot run code: never present a computed value such as a hash as if you ' +
  'had run it; say you could not run it.';

export const WEB_OFF_NOTE =
  'Web research is off for this reply: you cannot search the web. Do not say or suggest that you did, and say when a ' +
  'fact may be out of date.';
