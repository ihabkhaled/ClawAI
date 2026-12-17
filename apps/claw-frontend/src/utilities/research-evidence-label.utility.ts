import {
  RESEARCH_MODE_KEYS,
  RESEARCH_OTHER_TOOL_KEY,
  RESEARCH_PLATFORM_KIND_PREFIX,
  RESEARCH_SEARCH_TOOL_PREFIX,
  RESEARCH_SEARCH_WITH_TOOL_KEY,
  RESEARCH_SOURCE_KEYS,
  RESEARCH_TOOL_KEYS,
  RESEARCH_TOOL_PREFIX_KEYS,
  RESEARCH_TRACE_ADDRESS_PATTERN,
  RESEARCH_TRACE_OTHER_PHASE_KEY,
  RESEARCH_TRACE_PHASE_KEYS,
  RESEARCH_TRACE_PHASE_PREFIX_KEYS,
  RESEARCH_TRACE_PROBLEM_STATUSES,
  RESEARCH_TRACE_STATUS_KEYS,
} from '@/constants/research-evidence-label.constants';
import type { TranslateFunction } from '@/types';
import type { ResearchRoadmapSummary } from '@/types/research-notice.types';
import type { ResearchProviderKindSummary } from '@/types/research-provider-kind.types';
import { formatLocalList } from '@/utilities/list-format.utility';
import { researchPlatformDisplayName } from '@/utilities/research-platform-name.utility';
import { researchProviderKindBrand } from '@/utilities/research-provider-kind.utility';
import { researchRunWorkflowLabel } from '@/utilities/research-run.utility';
import { describeResearchWarning } from '@/utilities/research-warning.utility';

/**
 * Who found an item, by brand name; `null` for a kind the served catalogue (`kinds`) does not list, or before it
 * has loaded.
 */
export function researchProviderLabel(
  kind: string,
  kinds: readonly ResearchProviderKindSummary[] = [],
): string | null {
  if (kind.startsWith(RESEARCH_PLATFORM_KIND_PREFIX)) {
    return researchPlatformDisplayName(kind.slice(RESEARCH_PLATFORM_KIND_PREFIX.length));
  }
  return researchProviderKindBrand(kind, kinds);
}

/** How an item was read; `null` for a source this app does not know. */
export function researchSourceLabel(source: string, t: TranslateFunction): string | null {
  const key = RESEARCH_SOURCE_KEYS.get(source);
  return key === undefined ? null : t(key);
}

export function researchModeLabel(mode: string, t: TranslateFunction): string {
  const key = RESEARCH_MODE_KEYS.get(mode);
  return key === undefined ? mode : t(key);
}

function researchToolLabel(
  tool: string,
  t: TranslateFunction,
  kinds: readonly ResearchProviderKindSummary[],
): string {
  const known =
    RESEARCH_TOOL_KEYS.get(tool) ??
    RESEARCH_TOOL_PREFIX_KEYS.find(([prefix]) => tool.startsWith(prefix))?.[1];
  if (known !== undefined) {
    return t(known);
  }
  if (tool.startsWith(RESEARCH_SEARCH_TOOL_PREFIX)) {
    const kind = tool.slice(RESEARCH_SEARCH_TOOL_PREFIX.length).toUpperCase();
    const name = researchProviderLabel(kind, kinds);
    return name === null ? t(RESEARCH_OTHER_TOOL_KEY) : t(RESEARCH_SEARCH_WITH_TOOL_KEY, { name });
  }
  return t(RESEARCH_OTHER_TOOL_KEY);
}

/** The tools of a run in words, each named once, listed as the language lists; `—` for none. */
export function researchToolsLabel(
  tools: readonly string[],
  t: TranslateFunction,
  locale: string,
  kinds: readonly ResearchProviderKindSummary[] = [],
): string {
  const labels = new Set(tools.map((tool) => researchToolLabel(tool, t, kinds)));
  return formatLocalList([...labels], locale) || '—';
}

export function researchTracePhaseLabel(phase: string, t: TranslateFunction): string {
  const key =
    RESEARCH_TRACE_PHASE_KEYS.get(phase) ??
    RESEARCH_TRACE_PHASE_PREFIX_KEYS.find(([prefix]) => phase.startsWith(prefix))?.[1];
  return t(key ?? RESEARCH_TRACE_OTHER_PHASE_KEY);
}

export function researchTraceStatusLabel(status: string, t: TranslateFunction): string {
  const key = RESEARCH_TRACE_STATUS_KEYS.get(status);
  return key === undefined ? status : t(key);
}

/**
 * A trace line's message as shown. Its stored text is for operators: a step that warned or failed
 * gets a fixed sentence, and any step may show the page address it was about.
 */
export function describeResearchTraceMessage(
  message: string,
  status: string,
  t: TranslateFunction,
): { text: string | null; detail: string | null } {
  if (RESEARCH_TRACE_PROBLEM_STATUSES.has(status)) {
    return describeResearchWarning(message, t);
  }
  const address = RESEARCH_TRACE_ADDRESS_PATTERN.exec(message)?.[0];
  if (address === undefined) {
    return { text: null, detail: null };
  }
  return { text: null, detail: address.endsWith(':') ? address.slice(0, -1) : address };
}

/** The research line of a message's provenance: workflow, sources, tools and warnings. */
export function researchRoadmapLine(
  summary: ResearchRoadmapSummary,
  t: TranslateFunction,
  locale: string,
  kinds: readonly ResearchProviderKindSummary[] = [],
): string {
  const { workflow, itemCount, toolsUsed, warningCount = 0 } = summary;
  const parts = [
    typeof workflow === 'string' ? researchRunWorkflowLabel(workflow, t) : t('common.unknown'),
  ];
  if (typeof itemCount === 'number') {
    parts.push(t('researchNotice.provenance.items', { count: String(itemCount) }));
  }
  if (Array.isArray(toolsUsed) && toolsUsed.length > 0) {
    parts.push(researchToolsLabel(toolsUsed, t, locale, kinds));
  }
  if (warningCount > 0) {
    parts.push(t('researchNotice.provenance.warnings', { count: String(warningCount) }));
  }
  return parts.join(' • ');
}
