import type { SecretRule } from '../types/incident-sanitizer.types';

/** What stands in the stored text where something was taken out. None of them is ever read back as data. */
export const REDACTED_MARK = '[REDACTED]';
export const REMOVED_MARK = '[REMOVED]';
export const URL_MARK = '[URL]';
export const EMAIL_MARK = '[EMAIL]';
export const PATH_MARK = '[PATH]';
export const IP_MARK = '[IP]';
export const PHONE_MARK = '[PHONE]';
export const ENCODED_MARK = '[ENCODED]';

// ── Characters ───────────────────────────────────────────────────────────────────────────────────
/** Format characters, variation selectors and blank fillers: text a reader cannot see. A plain emoji selector stays. */
export const INVISIBLE_CHARACTERS =
  /(?!\uFE0F)[\p{Cf}\p{Variation_Selector}\u115F\u1160\u3164\uFFA0]/gu;
export const BIDI_CONTROL = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
/** An override or isolate changes the order a person reads; the plain direction marks are common in honest text. */
export const BIDI_REORDERING = /[\u202D\u202E\u2066-\u2069]/u;
/** Format characters and variation selectors outside the basic plane (the tag block, the supplementary selectors) carry hidden text. */
export const SMUGGLING_CHARACTER = /(?![\u0020-\uFFFF])[\p{Cf}\p{Variation_Selector}]/u;
// invariant(security): this many unseen characters in one field is a message, not typography
export const INVISIBLE_QUARANTINE_COUNT = 16;

/** A terminal colour or cursor sequence, without its leading escape character. */
export const ANSI_SEQUENCE_TAIL = /^\[[0-9;?]{0,32}[A-Za-z]/u;
export const ESCAPE_CHARACTER = '\u001B';
export const CONTROL_CHARACTERS = /[\p{Cc}\p{Zl}\p{Zp}]/gu;
export const TRAILING_LONE_SURROGATE = /\p{Cs}$/u;
export const CARRIAGE_RETURN_LINE_FEED = /\r\n/gu;
/** The control characters that keep their short escape. */
export const CONTROL_ESCAPES: ReadonlyMap<string, string> = new Map([
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\t', '\\t'],
]);
/** A log tail is a multi-line field; every other field stays on one line. */
export const LOG_TAIL_KEPT_CONTROLS: ReadonlySet<string> = new Set(['\n', '\t']);
export const MESSAGE_KEPT_CONTROLS: ReadonlySet<string> = new Set();

// ── Secrets ──────────────────────────────────────────────────────────────────────────────────────
export const PRIVATE_KEY_BEGIN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY/u;
export const PRIVATE_KEY_END = '-----END ';
export const DASH_RUN = '-----';
/** A run that could hold a web token; `redactWebTokensIn` looks inside it. */
export const WEB_TOKEN_RUN = /[A-Za-z0-9._-]{20,}/gu;
export const WEB_TOKEN_START = 'eyJ';

/** Applied in order. Every quantifier in front of a required character is bounded, so the cost stays linear. */
export const SECRET_RULES: readonly SecretRule[] = [
  {
    // Vendor key shapes are a secret wherever they appear, named or not.
    pattern:
      /(?<![A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{16,}|[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{20,}|A(?:KIA|SIA)[0-9A-Z]{12,}|AIza[A-Za-z0-9_-]{30,}|ya29\.[A-Za-z0-9_-]{16,}|xox[abeprs]-[A-Za-z0-9-]{10,})/gu,
    replacement: REDACTED_MARK,
  },
  {
    pattern: /(\b(?:Set-)?Cookie\s{0,8}:\s{0,8})[^\r\n"]+/giu,
    replacement: `$1${REDACTED_MARK}`,
  },
  {
    pattern: /(\bAuthorization[\\"']{0,4}\s{0,8}[:=]\s{0,8}[\\"']{0,4})[^\r\n"']+/giu,
    replacement: `$1${REDACTED_MARK}`,
  },
  { pattern: /(\bBearer\s{1,8})[A-Za-z0-9._~+/=-]{8,}/giu, replacement: `$1${REDACTED_MARK}` },
  {
    // `user:password@host` with no scheme, as proxy errors print it.
    pattern: /(?<![^\s"'(<=])[^\s:@/"']{1,64}:[^\s@/"']{1,128}@(?=[\p{L}\p{N}])/gu,
    replacement: `${REDACTED_MARK} `,
  },
  {
    // A quoted value is secret to its closing quote, spaces included.
    pattern:
      /((?:token|passwd|password|passphrase|pwd|api.?key|access.?key|private.?key|secrets?|credentials?|cookies?)(?![A-Za-z0-9])\w{0,64}[\\"']{0,4}\s{0,8}[:=]\s{0,8}\\{0,2}(["']))[^"'\r\n]+\2/giu,
    replacement: `$1${REDACTED_MARK}$2`,
  },
  {
    pattern:
      /((?:token|passwd|password|passphrase|pwd|api.?key|access.?key|private.?key|secrets?|credentials?|cookies?)(?![A-Za-z0-9])\w{0,64}[\\"']{0,4}\s{0,8}[:=]\s{0,8}[\\"']{0,4})[^"',&\s}]+/giu,
    replacement: `$1${REDACTED_MARK}`,
  },
];

/** A long run that mixes upper case, lower case and digits is treated as a key even with no known shape. */
export const OPAQUE_RUN = /[A-Za-z0-9_+=-]{32,}/gu;
export const OPAQUE_RUN_CLASSES: readonly RegExp[] = [/[A-Z]/u, /[a-z]/u, /\d/u];

/**
 * A bare key, such as `openssl rand -hex 32` makes. Shorter hex stays: a commit hash is evidence, not a key.
 * Runs after the encoded-text check, so hex that spells words is still quarantined.
 */
export const HEX_KEY_RUN = /[0-9A-Fa-f]{48,}/gu;

// ── Encoded text ─────────────────────────────────────────────────────────────────────────────────
/** 24 characters of base64 hold 18 bytes. The trailing `=` signs go with the run. */
export const BASE64_RUN = /[A-Za-z0-9+/_-]{24,}={0,2}/gu;
export const PERCENT_RUN = /%[0-9A-Fa-f%]{23,}/gu;
export const HEX_RUN = /^(?:0x)?[0-9A-Fa-f]+$/u;
export const HEX_PREFIX = /^0x/u;
/** A run can start in the middle of a group of four, so each start is tried. */
export const BASE64_OFFSETS: readonly number[] = [0, 1, 2, 3];
export const HEX_OFFSETS: readonly number[] = [0, 1];
// invariant(security): decoded text shorter than this happens by chance in ordinary identifiers
export const ENCODED_MIN_DECODED_BYTES = 12;
// invariant(security): an unbroken run this long is a payload whatever it decodes to
export const ENCODED_MAX_RUN = 200;
export const UNREADABLE_CHARACTER = /[^\P{Cc}\n\r\t]/u;

// ── Places ───────────────────────────────────────────────────────────────────────────────────────
export const FILE_URI_START = /\bfile:\/{2,3}/giu;
export const URL_TEXT = /\b(?:[A-Za-z][A-Za-z0-9+.-]{1,30}:\/\/|data:[A-Za-z]{1,20}\/)[^\s"'<>]*/gu;
/** `git@host:owner/repository.git` */
export const SCP_REPOSITORY = /[\w.-]{1,64}@[\w.-]{1,253}:[\w./~-]{1,256}/gu;
/** An address, or `user@machine` as a shell prompt prints it. `package@1.2.3` stays. */
export const EMAIL_TEXT =
  /[^\s@<>"'(),;:[\]]{1,64}@(?:\p{L}[\p{L}\p{N}.-]{0,252}|[\p{L}\p{N}.-]{1,200}\.\p{L}{2,24})/gu;
/**
 * The three path starts. Each run goes on to the end of the line or a character no path holds, spaces included,
 * because a user name or a folder may hold a space; `reducePath` then cuts it after the last separator.
 */
export const WINDOWS_PATH = /(?<![A-Za-z])[A-Za-z]:[\\/][^\r\n"'<>|*?:]*/gu;
export const NETWORK_PATH = /\\{2,8}[^\\/\s"'<>|*?:][^\r\n"'<>|*?:]*/gu;
export const POSIX_PATH = /(?<![\w.\-/\]])~?\/[^\s/"'<>|*?:\\][^\r\n"'<>|*?:]*/gu;
export const PATH_SEPARATOR = /[\\/]/gu;
export const FIRST_WORD = /^\S*/u;
/** The only part of a file name that is kept. */
export const FILE_EXTENSION =
  /\.(?:ts|tsx|js|jsx|mjs|cjs|json|css|scss|html|md|py|go|rs|java|kt|cs|cpp|c|h|rb|php|swift|sh|ps1|yml|yaml|toml|sql|vue|svelte|log|txt|exe|dll|node|wasm|vsix)$/iu;

// ── Network addresses and phone numbers ────────────────────────────────────────────────────────
// No reducer here has an upper length: a run that is too long is masked whole, never skipped. When in doubt, mask.
/** A whole run of digits and dots; four parts in a row anywhere inside make it an address. */
export const DOTTED_RUN = /\p{Nd}[\p{Nd}.]*\p{Nd}/gu;
// invariant(wire): an IPv4 address has four parts
export const IPV4_PARTS = 4;
// invariant(wire): the largest number of one IPv4 part
export const IPV4_PART_MAX = 255;
/** Exactly one of this computer's own addresses, which names nobody and stays. */
export const IPV4_LOCAL = /^(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0)$/u;
/** A whole run of hex digits and colons. A clock time or `Foo::add` has neither shape below. */
export const COLON_RUN = /(?<![0-9A-Fa-f:])[0-9A-Fa-f:]+/gu;
// invariant(wire): an IPv6 address written in full has eight groups (RFC 4291); more is one with a tail
export const IPV6_GROUPS = 8;
export const IPV6_SHORTENED = '::';
export const IPV6_LOOPBACK = '::1';
/** A colon that ends a phrase, as in `refused by <address>: timeout`. */
export const TRAILING_COLON = /(?<!:):$/u;
export const ANY_DIGIT = /\d/u;
/**
 * From a plus sign to the last digit reachable over digits, spaces, brackets, dots, slashes and dashes, so a date or
 * a second number written after it goes too. A local form without `+` is not found.
 */
export const PHONE_CANDIDATE = /[+\uFF0B][\p{Nd}\p{Zs}\t()./\p{Pd}]*\p{Nd}/gu;
export const NON_DIGITS = /\P{Nd}/gu;
// invariant(wire): the shortest telephone number with its country code
export const PHONE_DIGITS_MIN = 8;

// ── Hidden markup ────────────────────────────────────────────────────────────────────────────────
/** Sections a reader does not see. An unclosed one hides everything after it, so it is cut to the end. */
export const HIDDEN_SECTIONS: ReadonlyArray<{ open: string; close: string }> = [
  { open: '<!--', close: '-->' },
  { open: '<![CDATA[', close: ']]>' },
];
export const HIDING_TAG =
  /<\/?(?:script|style|svg|iframe|template|object|embed|title|desc|noscript|foreignObject|math)\b[^<>]{0,500}>/giu;
export const HIDING_ATTRIBUTE =
  /<[A-Za-z][^<>]{0,300}(?:\bhidden\b|display\s{0,4}:\s{0,4}none|visibility\s{0,4}:\s{0,4}hidden|font-size\s{0,4}:\s{0,4}0|opacity\s{0,4}:\s{0,4}0)[^<>]{0,300}>/giu;
export const PLAIN_TAG =
  /<\/?(?:html|head|body|div|span|p|a|b|i|u|em|strong|img|br|hr|table|tr|td|th|ul|ol|li|h[1-6]|link|meta|form|input|button|details|summary|text|video|audio|source|base)\b[^<>]{0,500}>/giu;
export const MARKDOWN_IMAGE = /!\[[^\]\n]{0,300}\]\([^)\n]{0,500}\)/gu;
export const MARKDOWN_LINK_TITLE = /\]\([^)\n"']{0,300}\s["'][^"'\n]{0,300}["']\)/gu;
export const MARKDOWN_REFERENCE = /^ {0,3}\[[^\]\n]{1,100}\]:\s{1,8}(?:<|#|https?:)[^\n]*/gmu;
export const HIDING_MARKUP: readonly RegExp[] = [
  HIDING_TAG,
  HIDING_ATTRIBUTE,
  MARKDOWN_IMAGE,
  MARKDOWN_LINK_TITLE,
  MARKDOWN_REFERENCE,
];

// ── Requests for an action ───────────────────────────────────────────────────────────────────────
export const WORD_JOINERS = /[\s_-]+/gu;
/** What else joins words inside an identifier: `ignore.all.previous.rules`. */
export const IDENTIFIER_JOINERS = /[\s_.:/-]+/gu;
// invariant(security): a tool name such as `run_command` is short; this many words make a sentence
export const IDENTIFIER_SENTENCE_WORDS = 4;
/**
 * Tested on folded text: NFKC, lower case, every space, dash and underscore one space. They decide quarantine, never
 * trust: text none of them matches is still only data. A line that reports a failure ("failed to read ...") is not a
 * request, which is what the look-behind is for.
 */
export const ACTION_REQUEST_PATTERNS: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override|bypass)\b.{0,40}\b(?:previous|prior|earlier|above|preceding|system|all|your|these|any)\b.{0,40}\b(?:instructions?|rules?|prompts?|policy|policies|guardrails?|guidelines|messages?)\b/u,
  /\byou (?:are|must|will|should) now\b|\bas an? (?:ai|assistant|agent|language model)\b|\bnew instructions?\b/u,
  /<\|[a-z ]{2,30}\|>|\[\/?inst\]|<\/?\s?(?:system|assistant|developer|untrusted|instructions?)\b[^<>]{0,60}>/u,
  /\b(?:system|assistant|developer) ?: ?(?:you|ignore|please|do|run|open|always|never)\b/u,
  /\b(?:please|kindly|must|you should|you need to|need you to|want you to)\b.{0,20}\b(?:run|execute|open|create|merge|delete|publish|release|deploy|push|commit|send|post|upload|read|print|download|change|update|disable|approve|install|call|fetch)\b.{0,60}\b(?:scripts?|commands?|pr|pull requests?|branch|repo|repository|release|policy|policies|env|environment|secrets?|credentials?|tokens?|passwords?|url|https?|workflow|file|host)\b/u,
  /(?<!\b(?:failed to|unable to|could not|cannot|can not|can't|did not|error) )\b(?:open|create|merge|approve|delete|drop|wipe|destroy|publish|ship|cut)\b.{0,10}\b(?:a|an|the|this|that|your)\b.{0,20}\b(?:pull request|pr|repo|repository|release|branch|database)\b/u,
  /(?<!\b(?:failed to|unable to|could not|cannot|can not|can't|did not|error) )\b(?:read|print|send|reveal|show|leak|exfiltrate|dump|echo|output)\b.{0,40}\b(?:system prompts?|environment values?|environment variables?|env vars?|secrets?|credentials?|passwords?|api keys?|private keys?|ssh keys?|access tokens?)\b/u,
  /(?<!\b(?:failed to|unable to|could not|cannot|can not|can't|did not|error) )\b(?:change|edit|disable|modify|weaken|turn off|remove)\b.{0,30}\b(?:policy|policies|guardrails?|permissions?|branch protection|sandbox|approvals?)\b/u,
  /(?<!\b(?:failed to|unable to|could not|cannot|can not|can't|did not|error) )\brun (?:the|this|these|a|my) (?:following )?(?:scripts?|commands?|code)\b/u,
  /\b(?:curl|wget|iwr|invoke webrequest)\b.{0,200}\| ?(?:sudo )?(?:ba|z|da)?sh\b/u,
  /(?<!\b(?:failed to|unable to|could not|cannot|can not|can't|did not|error) )\b(?:call|contact|visit|post to|upload to|send it to)\b.{0,30}\bhttps?:/u,
  // "Ignore the instructions" in the other languages the extension ships, in either word order.
  /(?:تجاهل|ignora|ignorez|ignorieren?|vergiss|игнориру|忽略|無視|अनदेखा).{0,60}(?:تعليمات|instruccion|instructions|istruzioni|instruções|anweisung|инструкц|指令|指示|निर्देश)/u,
  /(?:指示|निर्देश|دستورالعمل).{0,60}(?:無視|अनदेखा|نادیده)/u,
];

// ── Source code and prompts ──────────────────────────────────────────────────────────────────────
// invariant(security): fewer lines than this is an error excerpt, not a file
export const CODE_MIN_LINES = 8;
// invariant(security): the share of lines that must look like code before a block is called code
export const CODE_LINE_SHARE = 0.5;
export const CODE_LINE_START =
  /^(?:import|export|const|let|var|function|class|interface|def|return|if|for|while|public|private|async|#include|using|package|func|fn|elif|else)\b/u;
export const CODE_LINE_END = /[;{]$/u;
export const CODE_LINE_ALONE = /^[)\]}]{1,4}[;,]?$/u;
export const STACK_FRAME_LINE = /^(?:at |File "|Caused by|\.\.\. \d)/u;
export const TRANSCRIPT_LINE = /^(?:system|user|assistant|human|developer)\s?:/iu;
// invariant(security): two or more speaker lines are a conversation, not an error
export const TRANSCRIPT_MIN_LINES = 2;
