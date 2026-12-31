import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import type {
  ZeroRetentionMessageRow,
  ZeroRetentionPrismaPort,
} from '../../types/zero-retention.types';

export type FindTurnMessages = (args: {
  where: Record<string, unknown>;
  select: Record<string, true>;
}) => Promise<ZeroRetentionMessageRow[]>;

export type RedactMessage = (args: {
  where: { id: string };
  data: { content: string; originalContent: null; metadata: unknown };
}) => Promise<unknown>;

/** The repository's client over the two queries a purge makes. */
export function zeroRetentionPrisma(
  findMany: FindTurnMessages,
  update: RedactMessage,
): ZeroRetentionPrismaPort {
  return prismaDouble({ chatMessage: { findMany, update } });
}
