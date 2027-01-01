import { randomUUID } from 'node:crypto';

import { type Plan, type User, type UserCreateInput } from '../../../../../generated/prisma';
import { type PrismaService } from '../../prisma.service';

/** A user of this spec only: the database is shared by every spec file of the run. */
export function seedUser(
  prisma: PrismaService,
  over: Partial<UserCreateInput> = {},
): Promise<User> {
  const suffix = randomUUID();
  return prisma.orm.public.User.create({
    email: `${suffix}@example.test`,
    username: suffix,
    passwordHash: 'x',
    ...over,
  });
}

export function seedPlan(
  prisma: PrismaService,
  fields: Record<string, unknown> = {},
): Promise<Plan> {
  const slug = `spec-${randomUUID()}`;
  return prisma.orm.public.Plan.create({ name: slug, slug, ...fields });
}

/** A moment far in the past, its own per call: a window no other spec writes into. */
export function ownEpoch(): Date {
  const minutes = Number.parseInt(randomUUID().slice(0, 7), 16);
  return new Date(Date.UTC(1000, 0, 1) + minutes * 60_000);
}

export const later = (from: Date, ms: number): Date => new Date(from.getTime() + ms);
