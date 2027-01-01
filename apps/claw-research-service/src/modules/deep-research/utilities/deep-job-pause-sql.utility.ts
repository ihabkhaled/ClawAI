import type { ResearchJobStatus } from '../../../generated/prisma';
import { type SqlFragment, sqlFragment } from './deep-sql.utility';

export const jobStatusSql = (value: ResearchJobStatus): SqlFragment =>
  sqlFragment`${value}::"ResearchJobStatus"`;
