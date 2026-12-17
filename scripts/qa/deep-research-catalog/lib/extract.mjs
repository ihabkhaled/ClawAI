// Reads hostile HTML, XML and JSON as plain data. Nothing here executes or follows anything. Every scan is a single
// forward pass with indexOf, so a page full of unterminated tags cannot make it quadratic.
const MAX_TAG_LENGTH = 4000;
const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '-',
  hellip: '...',
};

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/giu, (whole, code) => {
    if (code[0] === '#') {
      const value =
        code[1].toLowerCase() === 'x'
          ? Number.parseInt(code.slice(2), 16)
          : Number.parseInt(code.slice(1), 10);
      return value > 0 && value < 0x110000 ? String.fromCodePoint(value) : ' ';
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Calls `visit(tagText)` for each opening tag with the given name. Tags longer than the cap are skipped. */
export function forEachTag(html, name, visit) {
  const lower = html.toLowerCase();
  const needle = `<${name}`;
  let from = 0;
  for (;;) {
    const start = lower.indexOf(needle, from);
    if (start === -1) {
      return;
    }
    const after = lower[start + needle.length];
    const end = lower.indexOf('>', start);
    if (end === -1) {
      return;
    }
    from = start + needle.length;
    if (after !== undefined && /[\s/>]/u.test(after) && end - start <= MAX_TAG_LENGTH) {
      visit(html.slice(start, end + 1));
    }
  }
}

/** Calls `visit({ attrs, text })` for each `<name ...>...</name>` block; an unterminated block ends the scan. */
export function forEachBlock(source, name, visit) {
  const lower = source.toLowerCase();
  const open = `<${name}`;
  const close = `</${name}>`;
  let from = 0;
  for (;;) {
    const start = lower.indexOf(open, from);
    if (start === -1) {
      return;
    }
    const after = lower[start + open.length];
    const tagEnd = lower.indexOf('>', start);
    if (tagEnd === -1) {
      return;
    }
    if (after === undefined || !/[\s/>]/u.test(after)) {
      from = start + open.length;
      continue;
    }
    const selfClosed = lower[tagEnd - 1] === '/';
    const end = selfClosed ? tagEnd + 1 : lower.indexOf(close, tagEnd);
    if (end === -1) {
      return;
    }
    visit({
      attrs: parseAttributes(source.slice(start, tagEnd + 1)),
      text: selfClosed ? '' : source.slice(tagEnd + 1, end),
    });
    from = selfClosed ? end : end + close.length;
  }
}

export function parseAttributes(tag) {
  const attrs = {};
  const inner = tag.slice(1, tag.endsWith('>') ? -1 : undefined);
  const space = inner.search(/\s/u);
  if (space === -1) {
    return attrs;
  }
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/gu;
  for (const match of inner.slice(space).matchAll(pattern)) {
    const key = match[1].toLowerCase();
    if (attrs[key] === undefined) {
      attrs[key] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
    }
  }
  return attrs;
}

function removeElements(html, names) {
  let out = html;
  for (const name of names) {
    const lower = out.toLowerCase();
    const open = `<${name}`;
    const close = `</${name}>`;
    const pieces = [];
    let keep = 0; // start of the text still kept
    let from = 0; // where the next search starts
    // once a closing tag or a > is missing from here on, it is missing for every later start: never search again (keeps this linear)
    let closeMissing = false;
    let gtMissing = false;
    for (;;) {
      const start = lower.indexOf(open, from);
      if (start === -1) {
        pieces.push(out.slice(keep));
        break;
      }
      const after = lower[start + open.length];
      if (after !== undefined && !/[\s/>]/u.test(after)) {
        // `<head` must not match `<header`: a longer tag name is another element, left untouched
        from = start + open.length;
        continue;
      }
      pieces.push(out.slice(keep, start));
      const end = closeMissing ? -1 : lower.indexOf(close, start);
      if (end === -1) {
        closeMissing = true;
        // an unterminated script or style hides the rest of the page; any other tag only loses its own opening tag
        if (name === 'script' || name === 'style') {
          break;
        }
        const tagEnd = gtMissing ? -1 : lower.indexOf('>', start);
        gtMissing = tagEnd === -1;
        keep = tagEnd === -1 ? start + open.length : tagEnd + 1;
        from = keep;
        continue;
      }
      keep = end + close.length;
      from = keep;
    }
    out = pieces.join(' ');
  }
  return out;
}

function stripTags(html) {
  const out = [];
  let from = 0;
  for (;;) {
    const open = html.indexOf('<', from);
    if (open === -1) {
      out.push(html.slice(from));
      break;
    }
    out.push(html.slice(from, open));
    const close = html.indexOf('>', open);
    if (close === -1) {
      break;
    }
    const name = html
      .slice(open + 1, close)
      .trim()
      .split(/[\s/]/u)[0]
      .replace(/^\//u, '')
      .toLowerCase();
    out.push(
      /^(p|div|br|li|ul|ol|h[1-6]|tr|td|article|section|blockquote|pre|table|hr)$/u.test(name)
        ? '\n'
        : ' ',
    );
    from = close + 1;
  }
  return out.join('');
}

function firstBlock(html, name) {
  let found = null;
  forEachBlock(html, name, (block) => {
    if (found === null || block.text.length > found.length) {
      found = block.text;
    }
  });
  return found;
}

/** Readable text of a page: article or main when present, otherwise the body, without scripts, menus and footers. */
export function htmlToText(html) {
  const cleaned = removeElements(html.replace(/<!--[\s\S]*?-->/gu, ' '), [
    'script',
    'style',
    'noscript',
    'template',
    'svg',
    'iframe',
    'head',
  ]);
  // A front page holds many small cards and a section page one big block: take the region with the most text.
  // 'form' is not removed: some sites (ASP.NET WebForms) put the whole page inside one form.
  const readRegion = (region) =>
    decodeEntities(
      stripTags(removeElements(region, ['nav', 'header', 'footer', 'aside', 'button'])),
    );
  const candidates = ['article', 'main', 'body']
    .map((name) => firstBlock(cleaned, name))
    .filter((region) => region !== null);
  const text = (candidates.length === 0 ? [cleaned] : candidates)
    .map(readRegion)
    .reduce((best, next) => (next.length > best.length ? next : best), '');
  return text
    .split('\n')
    .map((line) => line.replace(/\s+/gu, ' ').trim())
    .filter((line) => line !== '')
    .join('\n');
}

export function extractTitle(html) {
  const block = firstBlock(html, 'title');
  return block === null ? null : decodeEntities(block).replace(/\s+/gu, ' ').trim().slice(0, 200);
}

/** `meta` tags keyed by name or property, plus the html lang. */
export function extractMeta(html) {
  const meta = {};
  forEachTag(html, 'meta', (tag) => {
    const attrs = parseAttributes(tag);
    const key = (attrs.property ?? attrs.name ?? '').toLowerCase();
    if (key !== '' && attrs.content !== undefined && meta[key] === undefined) {
      meta[key] = attrs.content.slice(0, 500);
    }
  });
  forEachTag(html, 'html', (tag) => {
    const attrs = parseAttributes(tag);
    if (attrs.lang !== undefined) {
      meta.lang = attrs.lang.slice(0, 20);
    }
  });
  return meta;
}

/** `<link>` tags as `{ rel, type, href, title }`. */
export function extractLinkTags(html) {
  const links = [];
  forEachTag(html, 'link', (tag) => {
    const attrs = parseAttributes(tag);
    if (attrs.href !== undefined) {
      links.push({
        rel: (attrs.rel ?? '').toLowerCase(),
        type: (attrs.type ?? '').toLowerCase(),
        href: attrs.href,
        title: attrs.title ?? '',
      });
    }
  });
  return links;
}

/** `<a href>` links with their visible text, resolved against `base`, http(s) only, fragments removed. */
export function extractAnchors(html, base) {
  const anchors = [];
  forEachBlock(html, 'a', ({ attrs, text }) => {
    if (attrs.href === undefined || /^(javascript|mailto|tel|data):/iu.test(attrs.href.trim())) {
      return;
    }
    try {
      const url = new URL(attrs.href.trim(), base);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        url.hash = '';
        anchors.push({
          href: url.toString(),
          text: decodeEntities(stripTags(text)).replace(/\s+/gu, ' ').trim().slice(0, 160),
        });
      }
    } catch {
      /* not a URL */
    }
  });
  return anchors;
}

/** Parsed `application/ld+json` objects, `@graph` flattened. Invalid JSON is skipped. */
export function extractJsonLd(html) {
  const found = [];
  forEachBlock(html, 'script', ({ attrs, text }) => {
    if ((attrs.type ?? '').toLowerCase() !== 'application/ld+json' || text.length > 1_000_000) {
      return;
    }
    try {
      const walk = (node) => {
        if (Array.isArray(node)) {
          node.forEach(walk);
        } else if (node !== null && typeof node === 'object') {
          found.push(node);
          if (Array.isArray(node['@graph'])) {
            node['@graph'].forEach(walk);
          }
        }
      };
      walk(JSON.parse(text.trim()));
    } catch {
      /* hostile or broken JSON-LD */
    }
  });
  return found;
}

const ARTICLE_TYPES = new Set([
  'article',
  'newsarticle',
  'blogposting',
  'reportagenewsarticle',
  'techarticle',
  'scholarlyarticle',
  'socialmediaposting',
  'discussionforumposting',
  'liveblogposting',
  'opinionnewsarticle',
  'analysisnewsarticle',
]);

export function articleFromJsonLd(objects) {
  for (const object of objects) {
    const types = [object['@type']]
      .flat()
      .filter((type) => typeof type === 'string')
      .map((type) => type.toLowerCase());
    if (types.some((type) => ARTICLE_TYPES.has(type))) {
      const body =
        [object.articleBody, object.text].find((value) => typeof value === 'string') ?? '';
      const headline =
        typeof object.headline === 'string'
          ? object.headline
          : typeof object.name === 'string'
            ? object.name
            : '';
      const description = typeof object.description === 'string' ? object.description : '';
      return { headline, description, bodyChars: decodeEntities(stripTags(body)).trim().length };
    }
  }
  return null;
}

function cdata(text) {
  const trimmed = text.trim();
  return trimmed.startsWith('<![CDATA[') && trimmed.endsWith(']]>') ? trimmed.slice(9, -3) : text;
}

function innerText(block, name) {
  let found = null;
  forEachBlock(block, name, (inner) => {
    if (found === null) {
      found = inner;
    }
  });
  return found === null
    ? ''
    : decodeEntities(stripTags(decodeEntities(cdata(found.text))))
        .replace(/\s+/gu, ' ')
        .trim();
}

/** RSS 2.0 and Atom: `{ kind, items: [{ title, link, textChars, date }] }`, or null when the body is not a feed. */
export function parseFeed(xml, maxItems = 20) {
  const head = xml.slice(0, 4000).toLowerCase();
  const kind =
    head.includes('<rss') || head.includes('<rdf:rdf')
      ? 'rss'
      : head.includes('<feed')
        ? 'atom'
        : null;
  if (kind === null) {
    return null;
  }
  const items = [];
  forEachBlock(xml, kind === 'atom' ? 'entry' : 'item', (entry) => {
    if (items.length >= maxItems) {
      return;
    }
    let link = kind === 'atom' ? '' : innerText(entry.text, 'link');
    if (kind === 'atom') {
      forEachTag(entry.text, 'link', (tag) => {
        const attrs = parseAttributes(tag);
        if (
          link === '' &&
          attrs.href !== undefined &&
          (attrs.rel === undefined || attrs.rel === 'alternate')
        ) {
          link = attrs.href;
        }
      });
    }
    const body = [
      innerText(entry.text, 'content:encoded'),
      innerText(entry.text, 'content'),
      innerText(entry.text, 'description'),
      innerText(entry.text, 'summary'),
    ].reduce((best, value) => (value.length > best.length ? value : best), '');
    items.push({
      title: innerText(entry.text, 'title').slice(0, 200),
      link: link.trim(),
      textChars: body.length,
      date:
        innerText(entry.text, 'pubdate') ||
        innerText(entry.text, 'published') ||
        innerText(entry.text, 'updated') ||
        innerText(entry.text, 'dc:date'),
    });
  });
  return { kind, items };
}

/** Sitemap or sitemap index: `{ kind: 'urlset' | 'index', urls, newsTitles }`, or null. */
export function parseSitemap(xml, maxUrls = 200) {
  const head = xml.slice(0, 4000).toLowerCase();
  const kind = head.includes('<sitemapindex')
    ? 'index'
    : head.includes('<urlset')
      ? 'urlset'
      : null;
  if (kind === null) {
    return null;
  }
  const urls = [];
  const newsTitles = [];
  forEachBlock(xml, kind === 'index' ? 'sitemap' : 'url', (entry) => {
    if (urls.length >= maxUrls) {
      return;
    }
    const loc = innerText(entry.text, 'loc');
    if (loc !== '') {
      urls.push({ loc, lastmod: innerText(entry.text, 'lastmod') });
    }
    const title = innerText(entry.text, 'news:title');
    if (title !== '') {
      newsTitles.push(title);
    }
  });
  return { kind, urls, newsTitles };
}
