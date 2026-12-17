// A small RFC 9309 robots.txt reader: grouped User-agent lines, longest-match Allow/Disallow, `*` and `$`,
// Crawl-delay and Sitemap lines. Mirrors what research-service does, written again here because that code is TypeScript
// inside a service and this tool has no build step.

function stripComment(line) {
  const index = line.indexOf('#');
  return index === -1 ? line : line.slice(0, index);
}

export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = [];
  let collecting = true;
  for (const raw of String(text).split(/\r\n|\r|\n/u)) {
    const line = stripComment(raw).trim();
    const colon = line.indexOf(':');
    if (line === '' || colon === -1) {
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (!collecting) {
        current = [];
        collecting = true;
      }
      const group = { agent: value.toLowerCase(), rules: [], crawlDelay: null };
      groups.push(group);
      current.push(group);
    } else if (key === 'sitemap') {
      sitemaps.push(value);
    } else if (key === 'allow' || key === 'disallow' || key === 'crawl-delay') {
      collecting = false;
      for (const group of current) {
        if (key === 'crawl-delay') {
          const seconds = Number(value);
          group.crawlDelay = Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
        } else if (value !== '' || key === 'allow') {
          group.rules.push({ allow: key === 'allow', pattern: value });
        }
      }
    }
  }
  return { groups, sitemaps };
}

/** RFC 9309 pattern match without a regular expression: `*` is any run, a trailing `$` anchors the end. Linear in the path, so a hostile robots.txt cannot make it backtrack. */
function patternMatches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const pieces = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(pieces[0])) {
    return false;
  }
  if (pieces.length === 1) {
    return !anchored || path.length === pieces[0].length;
  }
  let position = pieces[0].length;
  for (const piece of pieces.slice(1, -1)) {
    const found = path.indexOf(piece, position);
    if (found === -1) {
      return false;
    }
    position = found + piece.length;
  }
  const last = pieces.at(-1);
  if (anchored) {
    return path.length - last.length >= position && path.endsWith(last);
  }
  return path.indexOf(last, position) !== -1;
}

function pickGroups(parsed, token) {
  const wanted = token.toLowerCase();
  const named = parsed.groups.filter(
    (group) => group.agent !== '*' && wanted.startsWith(group.agent),
  );
  if (named.length > 0) {
    return named;
  }
  return parsed.groups.filter((group) => group.agent === '*');
}

/** `{ allowed, matchedRule }` for a path-and-query string, for one product token. */
export function robotsVerdict(parsed, token, pathAndQuery) {
  const rules = pickGroups(parsed, token).flatMap((group) => group.rules);
  let best = null;
  for (const rule of rules) {
    if (rule.pattern === '' || !patternMatches(rule.pattern, pathAndQuery)) {
      continue;
    }
    const length = rule.pattern.length;
    if (
      best === null ||
      length > best.length ||
      (length === best.length && rule.allow && !best.allow)
    ) {
      best = { length, allow: rule.allow, pattern: rule.pattern };
    }
  }
  return best === null
    ? { allowed: true, matchedRule: null }
    : { allowed: best.allow, matchedRule: best.pattern };
}

export function robotsCrawlDelaySeconds(parsed, token) {
  const groups = pickGroups(parsed, token);
  const found = groups.find((group) => group.crawlDelay !== null);
  return found === undefined ? null : found.crawlDelay;
}
