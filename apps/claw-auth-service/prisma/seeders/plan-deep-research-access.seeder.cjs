// Fills `deepResearchStartAllowed` (whether the plan may start a job under the versioned price policy), the column
// added by migration 20261230100100. Its own seeder because plan-catalog never re-runs on an existing install.
// Nothing reads the column in this release. It only ever fills a NULL, so a value an administrator typed stays.
//
// Report retention is not seeded here: the days per plan are registry settings
// (deep-research-retention.settings.ts) and `deepResearchRetentionDays` stays NULL until an administrator sets it.
const FREE_SLUG = 'free';

// The free and default plans may not start a paid job. Any other plan follows what it has today: 0 jobs a month
// means an administrator switched Deep research off for it; a number, or no cap (NULL), means it is on.
function startAllowedFor(plan) {
  if (plan.slug === FREE_SLUG || plan.isDefault) {
    return false;
  }
  return plan.deepResearchJobsPerMonth !== 0;
}

async function run(db) {
  const plans = await db.orm.public.Plan.select(
    'id',
    'slug',
    'isDefault',
    'deepResearchJobsPerMonth',
  ).all();
  let switches = 0;
  // Paid plans this run switched OFF: each one is a person's decision to check before the policy is turned on.
  const switchedOff = [];
  for (const plan of plans) {
    const allowed = startAllowedFor(plan);
    const count = await db.orm.public.Plan.where({ id: plan.id })
      .where((row) => row.deepResearchStartAllowed.isNull())
      .updateAndCount({ deepResearchStartAllowed: allowed });
    switches += count;
    if (count > 0 && !allowed && plan.slug !== FREE_SLUG && !plan.isDefault) {
      switchedOff.push(plan.slug);
    }
  }
  console.warn(
    `[seed] plan-deep-research-access: switches=${switches} paidOff=${switchedOff.join(',')}`,
  );
  return { switches, switchedOff };
}

module.exports = {
  name: 'plan-deep-research-access',
  version: 1,
  payload: {},
  run,
  startAllowedFor,
  FREE_SLUG,
};
