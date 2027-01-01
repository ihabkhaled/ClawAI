-- ADR-251 amendment (2026-12-02): the owner raised every plan's monthly linked-media minutes by 20,
-- so a free user can try the feature. Additive and safe on production data: a row moves only while
-- it still holds the old starting value, so an admin's own edit is never overwritten.
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 20 WHERE "planSlug" = 'free' AND "monthlyMediaMinutes" = 0;
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 30 WHERE "planSlug" = 'starter' AND "monthlyMediaMinutes" = 10;
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 50 WHERE "planSlug" = 'plus' AND "monthlyMediaMinutes" = 30;
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 80 WHERE "planSlug" = 'pro' AND "monthlyMediaMinutes" = 60;
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 110 WHERE "planSlug" = 'team' AND "monthlyMediaMinutes" = 90;
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 140 WHERE "planSlug" = 'scale' AND "monthlyMediaMinutes" = 120;
