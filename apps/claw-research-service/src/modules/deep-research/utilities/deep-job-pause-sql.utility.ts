import { Prisma, type ResearchJobStatus } from '../../../generated/prisma';

export const jobStatusSql = (value: ResearchJobStatus): Prisma.Sql =>
  Prisma.sql`${value}::"ResearchJobStatus"`;
