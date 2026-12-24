import type {
  GeminiGenerateContentResponse,
  GeminiServerToolEntry,
  GeminiServerToolSelection,
  GeminiToolEvidence,
  GeminiToolSource,
  GeminiUrlMetadataEntry,
} from '../types/gemini.types';
import {
  GEMINI_SOURCE_TITLE_MAX_CHARS,
  GEMINI_SOURCE_URL_MAX_CHARS,
  GEMINI_SOURCE_URL_PATTERN,
  GEMINI_TOOL_CODE_EXECUTION,
  GEMINI_TOOL_GOOGLE_SEARCH,
  GEMINI_TOOL_URL_CONTEXT,
} from '../constants/gemini-server-tools.constants';

/**
 * The `tools` field of a native generateContent body, or undefined when no tool is switched on. The caller decides the
 * selection from admin settings; a call that is part of the research pipeline must pass undefined (research CLAUDE.md:
 * Gemini grounding never enters that pipeline).
 */
export function buildGeminiServerTools(
  selection: GeminiServerToolSelection | undefined,
): GeminiServerToolEntry[] | undefined {
  if (selection === undefined) {
    return undefined;
  }
  const tools: GeminiServerToolEntry[] = [];
  if (selection.googleSearch) {
    tools.push({ [GEMINI_TOOL_GOOGLE_SEARCH]: {} });
  }
  if (selection.urlContext) {
    tools.push({ [GEMINI_TOOL_URL_CONTEXT]: {} });
  }
  if (selection.codeExecution) {
    tools.push({ [GEMINI_TOOL_CODE_EXECUTION]: {} });
  }
  return tools.length > 0 ? tools : undefined;
}

function cleanSource(uri: string | undefined, title: string | undefined): GeminiToolSource | null {
  const url = uri === undefined || uri.length > GEMINI_SOURCE_URL_MAX_CHARS ? '' : uri.trim();
  return GEMINI_SOURCE_URL_PATTERN.test(url)
    ? { url, title: (title ?? '').trim().slice(0, GEMINI_SOURCE_TITLE_MAX_CHARS) }
    : null;
}

function urlMetadataOf(
  candidate: NonNullable<GeminiGenerateContentResponse['candidates']>[number],
): GeminiUrlMetadataEntry[] {
  const metadata = candidate.url_context_metadata ?? candidate.urlContextMetadata;
  return metadata?.url_metadata ?? metadata?.urlMetadata ?? [];
}

/**
 * What the vendor tools did in one response: unit counts for metering and the sources the answer cites. The search
 * count is the length of `webSearchQueries`, a lower bound: Google bills intermediate queries the response does not
 * list. Source text is untrusted data from the internet and is only ever shown, never obeyed.
 */
export function extractGeminiToolEvidence(
  data: GeminiGenerateContentResponse,
  maxSources: number,
): GeminiToolEvidence {
  const evidence: GeminiToolEvidence = {
    searchQueries: 0,
    urlRetrievals: 0,
    codeRuns: 0,
    sources: [],
  };
  const seen = new Set<string>();
  const addSource = (source: GeminiToolSource | null): void => {
    if (source !== null && !seen.has(source.url) && evidence.sources.length < maxSources) {
      seen.add(source.url);
      evidence.sources.push(source);
    }
  };
  for (const candidate of data.candidates ?? []) {
    evidence.searchQueries += candidate.groundingMetadata?.webSearchQueries?.length ?? 0;
    for (const chunk of candidate.groundingMetadata?.groundingChunks ?? []) {
      addSource(cleanSource(chunk.web?.uri, chunk.web?.title));
    }
    for (const entry of urlMetadataOf(candidate)) {
      evidence.urlRetrievals += 1;
      addSource(cleanSource(entry.retrieved_url ?? entry.retrievedUrl, undefined));
    }
    for (const part of candidate.content?.parts ?? []) {
      if (part.executable_code !== undefined || part.executableCode !== undefined) {
        evidence.codeRuns += 1;
      }
    }
  }
  return evidence;
}
