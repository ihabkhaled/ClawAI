import { type PrismaModels, type PrismaSession } from '../../../generated/prisma/client';

// The events whose payload names this user. Compared as jsonb, so only the string matches.
export function outboxEventsOfUser(
  orm: PrismaSession['orm'],
  userId: string,
): ReturnType<PrismaModels['OutboxEvent']['where']> {
  return orm.public.OutboxEvent.where((event, { fns }) =>
    fns.raw`(${event.payloadJson} -> 'userId') = to_jsonb(${userId}::text)`.returns('pg/bool@1'),
  );
}
