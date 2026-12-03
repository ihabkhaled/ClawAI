import { DEEP_RESEARCH_STOP_KEYS } from '@/constants/deep-research.constants';
import {
  RESEARCH_CODE_KEYS,
  RESEARCH_DEEP_STOP_TEXTS,
  RESEARCH_DEPTH_REASON_KEYS,
  RESEARCH_GENERIC_WARNING_KEY,
  RESEARCH_NOTICE_DETAIL_URL_PATTERN,
  RESEARCH_NOTICE_RULES,
  RESEARCH_PAGE_REASON_RULES,
  RESEARCH_SEARCH_CODE_KEYS,
} from '@/constants/research-warning.constants';
import { ResearchNoticeRuleKind } from '@/enums/research-notice-rule.enum';
import type { TranslateFunction } from '@/types';
import type { ResearchNotice, ResearchNoticeRule } from '@/types/research-notice.types';

function pageReasonKey(reason: string): string {
  const rule = RESEARCH_PAGE_REASON_RULES.find((candidate) => candidate.pattern.test(reason));
  return rule?.key ?? 'researchNotice.page.unread';
}

function noticeText(
  rule: ResearchNoticeRule,
  groups: Record<string, string>,
  t: TranslateFunction,
): string {
  const { reason = '', detail: _detail, ...params } = groups;
  if (rule.kind === ResearchNoticeRuleKind.PAGE_REASON) {
    return t(pageReasonKey(reason));
  }
  const text = Object.keys(params).length > 0 ? t(rule.key, params) : t(rule.key);
  if (rule.kind === ResearchNoticeRuleKind.DEPTH) {
    const why = RESEARCH_DEPTH_REASON_KEYS.get(reason);
    return why === undefined ? text : `${text} ${t(why)}`;
  }
  if (rule.kind === ResearchNoticeRuleKind.DEEP) {
    const stop = RESEARCH_DEEP_STOP_TEXTS.get(reason);
    return stop === undefined ? text : `${text} ${t(DEEP_RESEARCH_STOP_KEYS[stop])}`;
  }
  return text;
}

/** An address or a host list from the stored text; anything else (a `javascript:` text) is dropped. */
function noticeDetail(detail: string | undefined): string | null {
  if (detail === undefined || !RESEARCH_NOTICE_DETAIL_URL_PATTERN.test(detail)) {
    return null;
  }
  return detail.replace(' and ', ', ');
}

/**
 * A stored research warning or error as shown: one fixed translated sentence, plus the address it is
 * about. The stored text itself is never returned.
 */
export function describeResearchWarning(stored: string, t: TranslateFunction): ResearchNotice {
  // A stored code or key may carry a ": detail", which is not shown.
  const [head = ''] = stored.split(':', 1);
  const code = RESEARCH_CODE_KEYS.get(stored) ?? RESEARCH_SEARCH_CODE_KEYS.get(head);
  if (code !== undefined) {
    return { text: t(code), detail: null };
  }
  for (const rule of RESEARCH_NOTICE_RULES) {
    const match = rule.pattern.exec(stored);
    if (match !== null) {
      const groups = { ...match.groups };
      return { text: noticeText(rule, groups, t), detail: noticeDetail(groups['detail']) };
    }
  }
  return { text: t(RESEARCH_GENERIC_WARNING_KEY), detail: null };
}

/** A run's warnings as shown; two stored texts that read the same appear once. */
export function describeResearchWarnings(
  stored: readonly string[],
  t: TranslateFunction,
): ResearchNotice[] {
  const notices = new Map<string, ResearchNotice>();
  for (const warning of stored) {
    const notice = describeResearchWarning(warning, t);
    notices.set(`${notice.text}\n${notice.detail ?? ''}`, notice);
  }
  return [...notices.values()];
}
