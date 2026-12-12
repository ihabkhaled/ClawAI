// Commit message validation for slice:land, mirroring commitlint.config.cjs (conventional types,
// header <= 100, body lines <= 200, no sentence/start/pascal/upper-case subject) and the rules/63
// `Docs:` trailer, plus the attribution line every agent commit ends with.
export const CO_AUTHOR = 'Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>';
export const PR_FOOTER = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';

export const COMMIT_TYPES = [
  'feat',
  'fix',
  'docs',
  'style',
  'refactor',
  'perf',
  'test',
  'build',
  'ci',
  'chore',
  'revert',
];

export const MAX_HEADER = 100;
export const MAX_BODY_LINE = 200;

const HEADER = new RegExp(`^(${COMMIT_TYPES.join('|')})(\\([^)\\s][^)]*\\))?(!)?: (\\S.*)$`, 'u');

/** LF-normalised text, trailing blank lines trimmed, one final newline. */
export function normalizeMessage(text) {
  return `${text.replace(/\r\n?/gu, '\n').replace(/\s+$/u, '')}\n`;
}

/** Parse the trailers the checks care about (same grammar as tools/knowledge/docs-impact.mjs). */
function docsTrailers(lines) {
  return lines
    .slice(1)
    .filter((l) => !l.startsWith('#') && /^Docs:/u.test(l.trim()))
    .map((l) => {
      const value = l.trim().slice(5).trim();
      const none = /^none\s*(?:—|–|--|-|:)\s*(.+)$/iu.exec(value);
      if (none) return { kind: 'none', reason: none[1].trim() };
      if (/^none\b/iu.test(value)) return { kind: 'bare-none' };
      if (/^updated\s+\S/iu.test(value)) return { kind: 'updated' };
      return { kind: 'invalid', value };
    });
}

/**
 * Validate a commit message. Returns { ok, problems, header, body, normalized } where `body` is
 * everything after the header (used for the pull request description).
 */
export function validateMessage(text) {
  const normalized = normalizeMessage(text);
  const lines = normalized
    .replace(/\n$/u, '')
    .split('\n')
    .filter((l) => !l.startsWith('#'));
  const problems = [];
  const header = lines[0] ?? '';
  const match = HEADER.exec(header);
  if (!match) {
    problems.push(
      `header must be "<type>(<scope>): <subject>" with type one of ${COMMIT_TYPES.join(', ')}`,
    );
  } else {
    const subject = match[4];
    if (/^[A-Z]/u.test(subject)) problems.push('subject must start lower-case');
    if (subject.endsWith('.')) problems.push('subject must not end with a full stop');
  }
  if (header.length > MAX_HEADER) {
    problems.push(
      `header is ${String(header.length)} characters, the limit is ${String(MAX_HEADER)}`,
    );
  }
  if (lines.length > 1 && lines[1].trim() !== '')
    problems.push('line 2 must be blank (header, blank, body)');
  lines.slice(1).forEach((line, i) => {
    if (line.length > MAX_BODY_LINE) {
      problems.push(
        `body line ${String(i + 2)} is ${String(line.length)} characters, the limit is ${String(MAX_BODY_LINE)}`,
      );
    }
  });

  const trailers = docsTrailers(lines);
  if (trailers.length === 0) {
    problems.push(
      'no `Docs:` trailer: add `Docs: updated <what>` or `Docs: none — <specific reason>`',
    );
  }
  for (const t of trailers) {
    if (t.kind === 'bare-none')
      problems.push('`Docs: none` needs a reason: `Docs: none — <why no doc describes this>`');
    else if (t.kind === 'invalid')
      problems.push(
        `\`Docs: ${t.value}\` is invalid: use \`updated <what>\` or \`none — <reason>\``,
      );
    else if (t.kind === 'none' && t.reason.split(/\s+/u).length < 3) {
      problems.push('`Docs: none — <reason>` needs at least three words of reason');
    }
  }

  const last = [...lines].reverse().find((l) => l.trim() !== '');
  if (last !== CO_AUTHOR) problems.push(`the last line must be exactly "${CO_AUTHOR}"`);

  return {
    ok: problems.length === 0,
    problems,
    header,
    body: lines.slice(2).join('\n').trim(),
    normalized,
  };
}

/** Pull request body: the commit body (attribution line removed) and the generated-with footer. */
export function buildPrBody(body) {
  const cleaned = body
    .split('\n')
    .filter((l) => l !== CO_AUTHOR)
    .join('\n')
    .trim();
  return `${cleaned === '' ? 'Slice landed with slice:land.' : cleaned}\n\n${PR_FOOTER}\n`;
}
