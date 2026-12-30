import { Prisma, ResearchJobRemoval } from '../../../generated/prisma';
import { DEEP_DELETED_REPORT_MARK } from '../constants/deep-price-policy.constants';

/**
 * What a removed job loses: every text, and everything that says what it was about or where it was asked. Counters,
 * costs, price, status, plan and request key stay: they are the money record. The report is not in this list, because
 * whether one existed decides the price: write `REMOVED_REPORT` on the rows of `writtenReport` as well.
 */
export const REMOVED_JOB_TEXTS = {
  topic: '',
  questions: [],
  title: null,
  focus: null,
  language: null,
  languages: [],
  countries: [],
  report: Prisma.DbNull,
  researchPlan: Prisma.DbNull,
  planState: {},
  threadId: null,
  chatUserMessageId: null,
  chatAssistantMessageId: null,
} satisfies Prisma.ResearchJobUpdateManyMutationInput;

export const REMOVED_REPORT = {
  reportMarkdown: DEEP_DELETED_REPORT_MARK,
} satisfies Prisma.ResearchJobUpdateManyMutationInput;

/** Jobs that delivered a written report. An empty text is not a report: `settlementOf` gives such a job back. */
export function writtenReport(): Prisma.ResearchJobWhereInput {
  return { AND: [{ reportMarkdown: { not: null } }, { reportMarkdown: { not: '' } }] };
}

/** True when the owner removed the job; retention and an account deletion hide it too. */
export function removedByOwner(job: {
  deletedAt: Date | null;
  removal: ResearchJobRemoval | null;
}): boolean {
  return (
    job.deletedAt !== null && (job.removal ?? ResearchJobRemoval.OWNER) === ResearchJobRemoval.OWNER
  );
}
