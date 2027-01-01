-- What each user has used today of the plan's daily chat and message limits. The limits used to
-- count stored rows, so deleting a thread gave the allowance back. Additive: one new table.
CREATE TYPE "ChatDailyUsageKind" AS ENUM ('CHAT', 'MESSAGE');

CREATE TABLE "chat_daily_usage" (
    "user_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "kind" "ChatDailyUsageKind" NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_daily_usage_pkey" PRIMARY KEY ("user_id", "day", "kind")
);

-- Today's counters start from the rows stored today (UTC), so nobody's count changes at deploy and a
-- delete made right after it cannot give today's usage back. No existing row is changed or removed.
-- What was already deleted earlier today cannot be recovered.
INSERT INTO "chat_daily_usage" ("user_id", "day", "kind", "used")
SELECT "user_id",
       to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
       'CHAT'::"ChatDailyUsageKind",
       COUNT(*)::INTEGER
FROM "chat_threads"
WHERE "created_at" >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
GROUP BY "user_id"
ON CONFLICT DO NOTHING;

INSERT INTO "chat_daily_usage" ("user_id", "day", "kind", "used")
SELECT "thread"."user_id",
       to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
       'MESSAGE'::"ChatDailyUsageKind",
       COUNT(*)::INTEGER
FROM "chat_messages" AS "message"
JOIN "chat_threads" AS "thread" ON "thread"."id" = "message"."thread_id"
WHERE "message"."role" = 'USER'
  AND "message"."created_at" >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
GROUP BY "thread"."user_id"
ON CONFLICT DO NOTHING;
