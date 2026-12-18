import {
  RESEARCH_CATALOG_IMPORT_MAX_ROWS,
  RESEARCH_CATALOG_IMPORT_VANTAGE,
} from '@/constants/research-catalog-tools.constants';
import { ResearchCatalogImportProblem } from '@/enums/research-catalog-import-problem.enum';
import { ResearchCatalogVerdict } from '@/enums/research-catalog-verdict.enum';
import type {
  ResearchCatalogImportLineError,
  ResearchCatalogImportParse,
  ResearchCatalogImportSite,
} from '@/types/research-catalog-tools.types';

const VERDICTS: readonly string[] = Object.values(ResearchCatalogVerdict);
const DOMAIN_SHAPE = /^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]{2,}$/iu;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The first problem with one site, or null. A site that passes still goes through the server's full check. */
export function importSiteProblem(value: unknown): ResearchCatalogImportProblem | null {
  if (!isRecord(value)) {
    return ResearchCatalogImportProblem.NOT_AN_OBJECT;
  }
  const domain = value['domain'];
  if (typeof domain !== 'string' || !DOMAIN_SHAPE.test(domain.trim())) {
    return ResearchCatalogImportProblem.DOMAIN_MISSING;
  }
  const verdict = value['verdict'];
  if (typeof verdict !== 'string' || !VERDICTS.includes(verdict)) {
    return ResearchCatalogImportProblem.VERDICT_INVALID;
  }
  return null;
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** One whole JSON document `{ runId, vantage, sites: [...] }` (the probe tool's output), or null when it is not one. */
function wholeDocument(text: string): Record<string, unknown> | null {
  if (!text.trimStart().startsWith('{')) {
    return null;
  }
  const parsed = tryParse(text);
  return parsed.ok && isRecord(parsed.value) && Array.isArray(parsed.value['sites'])
    ? parsed.value
    : null;
}

/** The sites and their line numbers: array entries of a whole document, or one JSON object per line. */
function candidates(text: string): {
  runId: string | null;
  vantage: string | null;
  items: { line: number; value: unknown; invalid: boolean }[];
} {
  const document = wholeDocument(text);
  if (document !== null) {
    const sites = document['sites'] as unknown[];
    return {
      runId: typeof document['runId'] === 'string' ? document['runId'] : null,
      vantage: typeof document['vantage'] === 'string' ? document['vantage'] : null,
      items: sites.map((value, index) => ({ line: index + 1, value, invalid: false })),
    };
  }
  const items = text.split(/\r?\n/u).flatMap((raw, index) => {
    if (raw.trim() === '') {
      return [];
    }
    const parsed = tryParse(raw);
    return [{ line: index + 1, value: parsed.ok ? parsed.value : null, invalid: !parsed.ok }];
  });
  return { runId: null, vantage: null, items };
}

/**
 * Reads a paste or a file into sites, with the problems per line. Nothing is sent: this only decides what the preview
 * shows. A line that is not JSON, not an object, has no domain, an unknown verdict or a domain already seen is a
 * problem; more than the server's row limit is one problem on the first line over it.
 */
export function parseResearchCatalogImport(text: string, now: Date): ResearchCatalogImportParse {
  const { runId, vantage, items } = candidates(text);
  const errors: ResearchCatalogImportLineError[] = [];
  const sites: ResearchCatalogImportSite[] = [];
  const seen = new Set<string>();
  for (const [position, item] of items.entries()) {
    if (position >= RESEARCH_CATALOG_IMPORT_MAX_ROWS) {
      errors.push({ line: item.line, problem: ResearchCatalogImportProblem.TOO_MANY_LINES });
      break;
    }
    const problem = item.invalid
      ? ResearchCatalogImportProblem.INVALID_JSON
      : importSiteProblem(item.value);
    if (problem !== null) {
      errors.push({ line: item.line, problem });
      continue;
    }
    const site = item.value as ResearchCatalogImportSite;
    const domain = site.domain.trim().toLowerCase();
    if (seen.has(domain)) {
      errors.push({ line: item.line, problem: ResearchCatalogImportProblem.DUPLICATE_DOMAIN });
      continue;
    }
    seen.add(domain);
    sites.push({ ...site, domain });
  }
  if (sites.length === 0 && errors.length === 0) {
    return { payload: null, errors };
  }
  return {
    payload: {
      runId: runId ?? `ui-${now.toISOString()}`,
      vantage: vantage ?? RESEARCH_CATALOG_IMPORT_VANTAGE,
      sites,
    },
    errors,
  };
}
