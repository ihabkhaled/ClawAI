// Price versions published by the seeders carry no frozen shares. Fills only the empty ones, on every start, so it
// is not a versioned seeder; a version that has them is never changed.
async function run(db) {
  const empty = await db.orm.public.PlanPriceVersion.where((version) =>
    version.creditPercentBps.isNull(),
  )
    .include('plan', (plan) => plan.select('paygCreditPercentBps', 'costLimitPercentBps'))
    .all();
  for (const version of empty) {
    const monthly = await db.orm.public.PlanPriceVersion.where({
      planId: version.planId,
      billingInterval: 'MONTHLY',
      isActive: true,
    }).first();
    await db.orm.public.PlanPriceVersion.where({ id: version.id }).updateFirst({
      creditPercentBps: version.plan.paygCreditPercentBps,
      costLimitPercentBps: version.plan.costLimitPercentBps,
      monthlyBaseMinor: monthly?.amountMinor ?? 0,
    });
  }
  await pinUnpinned(db);
}

// The release before this one, still running during a deploy or again after a rollback, writes assignments without a
// version: those would follow every later price change. They get the version on sale now, as in migration
// 20261225040000_plan_shares, and the wallet with them, so a grant already made keeps its rate. A pin is never changed.
async function pinUnpinned(db) {
  const pin = db.raw.sql`
    WITH pinned AS (
      UPDATE "user_plan_assignments" AS a
      SET "plan_price_version_id" = v."id"
      FROM "plan_price_versions" AS v
      WHERE a."status" = 'ACTIVE' AND a."plan_price_version_id" IS NULL
        AND v."plan_id" = a."plan_id" AND v."billing_interval" = 'MONTHLY' AND v."is_active"
      RETURNING a."user_id", a."plan_id", a."plan_price_version_id", a."entitlement_valid_until"
    )
    UPDATE "user_credit_wallets" AS w
    SET "period_grant_price_version_id" = p."plan_price_version_id"
    FROM pinned AS p
    WHERE p."user_id" = w."user_id" AND p."plan_id" = w."period_grant_plan_id"
      AND (p."entitlement_valid_until" IS NULL OR p."entitlement_valid_until" > NOW())`;
  await db.execute(pin.affectedCount().build());
}

module.exports = { run };
