import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ROUTES } from '@/constants/routes.constants';

/**
 * An internal link to a page that does not exist is a 404 from the main navigation. This reads the real route tree
 * (every `page.tsx` under `src/app`) and fails on a link, a ROUTES entry or a service-built URL that matches none.
 */
const SRC = path.resolve(__dirname, '../..');
const APP_DIR = path.join(SRC, 'app');
const AGENT_SERVICE_DIR = path.resolve(SRC, '../../claw-agent-service/src');
/** A frontend-only checkout has no sibling workspace to read; that one assertion is skipped, never thrown. */
const HAS_AGENT_SERVICE = existsSync(AGENT_SERVICE_DIR);
const LANGUAGE_PREFIX = '/${';
/** Repositories and services hold API paths (`/llamacpp/...`), not pages. */
const API_CALL_DIRS = /[\\/](?:repositories|services)[\\/]/u;

function listFiles(dir: string, accept: (name: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'node_modules'
        ? []
        : listFiles(full, accept);
    }
    return accept(entry.name) ? [full] : [];
  });
}

/** The segments of each page, without route groups: `['agent', 'recipe-runs', '[runId]']`. */
function pageSegments(): string[][] {
  return listFiles(APP_DIR, (name) => name === 'page.tsx').map((file) =>
    path
      .relative(APP_DIR, path.dirname(file))
      .split(path.sep)
      .filter((segment) => segment.length > 0 && !/^\(.*\)$/u.test(segment)),
  );
}

function segmentsMatch(pattern: string[], parts: string[]): boolean {
  for (const [index, segment] of pattern.entries()) {
    if (segment.startsWith('[[...')) {
      return true;
    }
    if (segment.startsWith('[...')) {
      return parts.length > index;
    }
    const part = parts[index];
    if (part === undefined || (!segment.startsWith('[') && segment !== part)) {
      return false;
    }
  }
  return pattern.length === parts.length;
}

const PAGES = pageSegments();
const opens = (address: string): boolean => {
  const clean = address.split('?')[0]?.split('#')[0] ?? '';
  const parts = clean.split('/').filter((part) => part.length > 0);
  return parts.length === 0 || PAGES.some((pattern) => segmentsMatch(pattern, parts));
};

describe('every internal link names a page that exists', () => {
  it('finds the route tree', () => {
    expect(PAGES.length).toBeGreaterThan(100);
    expect(opens('/agent/connect')).toBe(true);
    expect(opens('/agent/no-such-page')).toBe(false);
  });

  it('opens every ROUTES entry', () => {
    const missing: string[] = [];
    for (const [name, value] of Object.entries(ROUTES)) {
      const address = typeof value === 'function' ? value('sample-id') : value;
      if (!opens(address)) {
        missing.push(`${name} -> ${address}`);
      }
    }

    expect(missing).toEqual([]);
  });

  it('opens every literal href, path and redirect written in the source', () => {
    const literal =
      /(?:href|to|push|replace|redirect|path|route|url|link|cta)\s*[=:(]\s*\{?\s*['"`](\/[\w\-/[\]${}.]*)/gu;
    const missing: string[] = [];
    const sources = listFiles(SRC, (name) => /\.tsx?$/u.test(name) && !/\.test\./u.test(name));
    for (const file of sources.filter((name) => !API_CALL_DIRS.test(name))) {
      for (const match of readFileSync(file, 'utf8').matchAll(literal)) {
        const raw = match[1] ?? '';
        const address = raw.replaceAll(/\$\{[^}]+\}/gu, 'x');
        const skipped =
          raw.startsWith(LANGUAGE_PREFIX) ||
          /^\/(?:api|marketing|_next)(?:\/|$)/u.test(address) ||
          address === '/en/...';
        if (!skipped && !opens(address)) {
          missing.push(`${path.relative(SRC, file)}: ${raw}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it.skipIf(!HAS_AGENT_SERVICE)('opens every page a service links the person to', () => {
    // The agent-service setting is named in the pattern only as text it searches for, never read as a variable.
    const built = /APP_URL\}(\/[a-zA-Z0-9_\-/]+)/gu;
    const missing: string[] = [];
    for (const file of listFiles(AGENT_SERVICE_DIR, (name) => /\.ts$/u.test(name))) {
      for (const match of readFileSync(file, 'utf8').matchAll(built)) {
        const address = match[1] ?? '';
        if (!opens(address)) {
          missing.push(`${path.relative(AGENT_SERVICE_DIR, file)}: ${address}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
