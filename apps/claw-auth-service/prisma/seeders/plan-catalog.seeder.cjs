// Versioned plan-catalog seeder: the seven public plans, their versioned
// prices, quota ceilings, product limits, model-access policy and feature rules.
//
// Money is integer minor units ($5.00 => 500) and provider cost is integer
// micro-USD ($0.75 => 750000). No float ever touches a billing value.
//
// The existing free/pro/team rows predate billing and may have been edited by an
// administrator. This seeder updates them ONLY when they still match the old
// system-seed fingerprint; an edited row is left alone and reported. Getting
// this wrong would silently overwrite a customer's tuned production plan.

const FREE = 'free';

// computeDiscountedIntervalMinor: N months at the monthly rate, 10% off,
// rounded once to the nearest integer minor unit (never truncated, never a
// float). Computed here at seed time and written as an immutable
// PlanPriceVersion row — never recomputed at checkout.
function computeDiscountedIntervalMinor(monthlyMinor, months) {
  return Math.round(monthlyMinor * months * 0.9);
}

// dailyTokens / weeklyTokens / monthlyTokens are cost-normalized ("weighted")
// tokens: 1,000,000 weighted tokens == $1.00 of estimated provider cost.
// monthlyCostCeilingMicroUsd is an internal profitability control and is NEVER
// returned to a normal user.
const { planColumnValues } = require('../seed-client.cjs');
const catalogData = require('./plan-catalog.json');

for (const plan of catalogData.plans) {
  // The catalog value is only the DEFAULT a fresh database starts with (30 on
  // free). The administrator edits it per plan afterwards and re-seeding never
  // rewrites an edited row, so any whole number of days in range is legal here.
  const days = plan.trialDurationDays;
  if (plan.isTrial === true && !(Number.isInteger(days) && days >= 1 && days <= 3650)) {
    throw new Error(`Trial plan ${plan.slug} needs a trial length of 1 to 3650 days`);
  }
}

// costCeilingMicroUsd arrives as a STRING because JSON has no BigInt. Money is
// never a float here, so it is widened to BigInt rather than Number.
const PLAN_CATALOG = catalogData.plans.map((plan) => ({
  ...plan,
  isTrial: plan.isTrial === true,
  trialDurationDays: plan.isTrial === true ? plan.trialDurationDays : null,
  monthlyCostCeilingMicroUsd: BigInt(plan.costCeilingMicroUsd),
  paygCreditPercentBps: plan.paygCreditPercentBps,
}));

// What the pre-billing seeder wrote for free/pro/team. A row still matching one
// of these is untouched by an administrator and is safe to upgrade in place.
const LEGACY_FINGERPRINTS = {
  free: { dailyTokenQuota: 50_000, allowJudgeMode: false, allowResearchMode: false },
  pro: { dailyTokenQuota: 500_000, allowJudgeMode: true, allowResearchMode: true },
  team: { dailyTokenQuota: 5_000_000, allowJudgeMode: true, allowResearchMode: true },
};

function matchesLegacyFingerprint(plan) {
  const fingerprint = LEGACY_FINGERPRINTS[plan.slug];
  if (!fingerprint) {
    return false;
  }
  return Object.entries(fingerprint).every(([field, value]) => plan[field] === value);
}

// Boolean projections kept in sync with the feature rules so existing callers
// that still read Plan.allow* keep working during the compatibility window.
function booleanProjections(features) {
  const enabled = (key) => features[key].accessMode !== 'DISABLED';
  return {
    allowCompareMode: enabled('COMPARE_MODE'),
    allowJudgeMode: enabled('JUDGE_MODE'),
    allowResearchMode: enabled('RESEARCH_MODE'),
    allowCriticReview: enabled('CRITIC_REVIEW'),
    allowWorkspaces: enabled('WORKSPACES'),
    allowMemory: enabled('MEMORY'),
    allowContextPacks: enabled('CONTEXT_PACKS'),
  };
}

// The 9 orchestration-lab gates are plain per-plan booleans (no quota/limit
// tracking, unlike the features map above) — a lab is either available on a
// tier or it isn't. Read straight off `definition.labs` rather than routing
// through PlanFeatureKey/PlanFeatureRule, which exists for usage-limited
// trials this simple on/off gate doesn't need.
function labGateProjections(labs) {
  return {
    allowConsensusMode: labs.consensusMode === true,
    allowEscalationChain: labs.escalationChain === true,
    allowRepairLab: labs.repairLab === true,
    allowTaskDecomposer: labs.taskDecomposer === true,
    allowBestOfN: labs.bestOfN === true,
    allowVerifier: labs.verifier === true,
    allowPipelineLab: labs.pipelineLab === true,
    allowCostEnsemble: labs.costEnsemble === true,
    allowRolePack: labs.rolePack === true,
  };
}

// Media gates (ADR-122): plain per-plan values read off `definition.media`.
// A missing block yields the FREE defaults (off, 60 s) — never null, which
// would mean unlimited video.
const FREE_MAX_VIDEO_SECONDS = 60;

function mediaGateProjections(media) {
  const block = media ?? {};
  return {
    allowImageGeneration: block.imageGeneration === true,
    allowHelperVision: block.helperVision === true,
    allowTextToSpeech: block.textToSpeech === true,
    maxVideoSeconds:
      block.maxVideoSeconds === undefined ? FREE_MAX_VIDEO_SECONDS : block.maxVideoSeconds,
  };
}

// Plugins gate and caps (plugins-and-mcp-design.md section 5). Unlike the media
// gates the gate defaults to ON: a missing block is "enabled" with the FREE caps
// (5 installs, 0 own MCP servers) -- never null, which would mean unlimited.
const FREE_MAX_INSTALLED_PLUGINS = 5;
const FREE_MAX_USER_MCP_SERVERS = 0;
const FREE_MAX_PLUGIN_CALLS_PER_DAY = 20;

function pluginGateProjections(plugins) {
  const block = plugins ?? {};
  return {
    allowPlugins: block.enabled !== false,
    maxInstalledPlugins:
      block.maxInstalled === undefined ? FREE_MAX_INSTALLED_PLUGINS : block.maxInstalled,
    maxUserMcpServers:
      block.maxUserMcpServers === undefined ? FREE_MAX_USER_MCP_SERVERS : block.maxUserMcpServers,
    maxPluginCallsPerDay:
      block.maxCallsPerDay === undefined ? FREE_MAX_PLUGIN_CALLS_PER_DAY : block.maxCallsPerDay,
  };
}

// The Thread allowance columns (ADR-242), from a plan's `threads` block: per UTC month and for the
// life of the account, null = no cap, 0 = none. They are NOT feature rules. Existing rows are moved
// by migration 20261130220100_plan_feature_access_and_thread_allowance.
function threadAllowanceProjection(threads) {
  const block = threads ?? {};
  return {
    maxThreadGenerationsPerMonth: block.perMonth ?? null,
    maxThreadGenerationsLifetime: block.lifetime ?? null,
  };
}

// The Deep research allowance columns, from a plan's `deepResearch` block: jobs per UTC month
// (null = no cap, 0 = none) and how much work one job may do. A missing block, or a missing field,
// is 0 jobs and STANDARD -- never null, which would mean unlimited. Existing rows are moved by
// migration 20261217110100_plan_deep_research_allowance and an edited row is never rewritten.
// Not in the checksummed `payload`, same as the media gates.
const DEEP_RESEARCH_JOB_SIZES = ['STANDARD', 'LARGE'];

function deepResearchProjection(block) {
  const value = block ?? {};
  return {
    deepResearchJobsPerMonth: value.perMonth === undefined ? 0 : value.perMonth,
    deepResearchJobSize: DEEP_RESEARCH_JOB_SIZES.includes(value.size) ? value.size : 'STANDARD',
    // The per-job money cap (ADR-311). A missing value is null (the plan sets none), never a number.
    deepResearchMaxCostMicroUsdPerJob:
      value.maxCostMicroUsdPerJob === undefined ? null : value.maxCostMicroUsdPerJob,
  };
}

// Free credit-connector requests per month (ADR-142). A missing value is 0 --
// never null, which would mean unlimited. Fresh installs only (create/upgrade
// branches); existing rows are moved by migration
// 20261001150000_credit_connector_free_allowance and an administrator-edited row
// is never rewritten. Not in the checksummed `payload`, same as the media gates.
function creditAllowanceProjection(definition) {
  const value = definition.creditConnectorFreeRequestsPerMonth;
  // The meter and the price limit (ADR-162): a missing value is null (none), never a number.
  const budget = definition.creditConnectorFreeBudgetMicroUsd;
  const modelCap = definition.creditConnectorFreeMaxModelOutputMicroUsd;
  return {
    creditConnectorFreeRequestsPerMonth: value === undefined ? 0 : value,
    creditConnectorFreeBudgetMicroUsd: budget === undefined ? null : budget,
    creditConnectorFreeMaxModelOutputMicroUsd: modelCap === undefined ? null : modelCap,
  };
}

// Mirrors POPULAR_PLAN_KEY in src/modules/plans/constants/popular-plan.constants.ts.
// The seeder is plain JS run by the seed and cannot import the TS source.
const POPULAR_PLAN_KEY = 'popular';

function planColumns(definition) {
  return {
    name: definition.name,
    description: definition.description,
    displayOrder: definition.displayOrder,
    isDefault: definition.isDefault,
    // Deliberately NOT version-bumped for this field. Existing installs get the
    // badge from migration 20260827200000, which backfills `pro`; bumping the
    // catalog version would re-run the whole seed and could overwrite quotas an
    // operator has since edited. Fresh installs take it from here.
    isPopular: definition.isPopular === true,
    popularKey: definition.isPopular === true ? POPULAR_PLAN_KEY : null,
    isTrial: definition.isTrial,
    trialDurationDays: definition.trialDurationDays,
    isActive: true,
    isPublic: true,
    currency: 'USD',
    // Legacy decimal columns stay populated for compatibility; the versioned
    // price rows below are the authoritative billing source.
    priceMonthly: definition.monthlyMinor / 100,
    priceYearly: definition.yearlyMinor === null ? null : definition.yearlyMinor / 100,
    dailyTokenQuota: definition.dailyTokens,
    weeklyTokenQuota: definition.weeklyTokens,
    monthlyTokenQuota: definition.monthlyTokens,
    monthlyProviderCostCeilingMicroUsd: definition.monthlyCostCeilingMicroUsd,
    // Share of the plan price that becomes connector credit. Deliberately NOT
    // in the exported `payload` below: including it would change the v2
    // checksum on every existing install and warn on every boot, and the
    // dedicated plan-payg-percent seeder is what moves existing rows. Same
    // reasoning as the isPopular note above.
    paygCreditPercentBps: definition.paygCreditPercentBps,
    // The money limit as a share of the monthly price (REQ-PRICE-001). Not in `payload`, like the line above.
    costLimitPercentBps: definition.costLimitPercentBps ?? null,
    maxConcurrentRequests: definition.maxConcurrentRequests,
    maxChatsPerDay: definition.chatsPerDay,
    maxMessagesPerDay: definition.messagesPerDay,
    maxWorkspaceConnections: definition.workspaces,
    maxContextPacks: definition.contextPacks,
    maxMemoryItems: definition.memoryItems,
    modelAccessMode: definition.modelAccessMode,
    allowedCostClasses: definition.allowedCostClasses,
    ...booleanProjections(definition.features),
    ...labGateProjections(definition.labs),
    // Fresh installs only (the create/upgrade branches). Existing rows are moved
    // by migration 20260925200000_add_media_plan_gates. Deliberately not in the
    // checksummed `payload` below, for the reason the isPopular note gives.
    ...mediaGateProjections(definition.media),
    // Same rule for the plugins gate: existing rows are moved by migration
    // 20261013100000_add_plugins_plan_gate.
    ...pluginGateProjections(definition.plugins),
    ...creditAllowanceProjection(definition),
    ...threadAllowanceProjection(definition.threads),
    ...deepResearchProjection(definition.deepResearch),
  };
}

// A plan with a monthly price version is already in billing, so it is not the pre-billing baseline however its
// quotas read. Without this, a catalog version bump wrote the catalog's prices and quotas over an edited plan
// whose daily quota equalled the old seed figure.
async function isPreBillingRow(db, plan) {
  if (!matchesLegacyFingerprint(plan)) {
    return false;
  }
  const monthly = await db.orm.public.PlanPriceVersion.where({
    activeKey: `${plan.id}:MONTHLY`,
  }).first();
  return !monthly;
}

async function upsertPrices(db, planId, definition) {
  const intervals = [
    ['MONTHLY', definition.monthlyMinor],
    // QUARTERLY/SEMIANNUAL are derived from monthlyMinor, so they can only be
    // computed when it exists. No current plan has a null monthlyMinor (only
    // yearlyMinor is nullable), but guarding here means
    // computeDiscountedIntervalMinor is never called with a null input even if
    // a future plan definition omits it — the entry is simply never
    // constructed, rather than relying on the `amountMinor === null` check
    // below to catch a NaN produced by the math.
    ...(definition.monthlyMinor === null
      ? []
      : [
          ['QUARTERLY', computeDiscountedIntervalMinor(definition.monthlyMinor, 3)],
          ['SEMIANNUAL', computeDiscountedIntervalMinor(definition.monthlyMinor, 6)],
        ]),
    ['YEARLY', definition.yearlyMinor],
  ];
  for (const [billingInterval, amountMinor] of intervals) {
    if (amountMinor === null) {
      continue;
    }
    const activeKey = `${planId}:${billingInterval}`;
    const existing = await db.orm.public.PlanPriceVersion.where({ activeKey }).first();
    if (existing) {
      continue;
    }
    await db.orm.public.PlanPriceVersion.create({
      planId,
      billingInterval,
      currency: 'USD',
      amountMinor,
      version: 1,
      isActive: true,
      activeKey,
    });
  }
}

// On a plan that has its rules, a missing file rule means "use the platform default": an administrator removed it, and
// migrations 20260919200100 and 20261222100100 had already written one for every plan. It is never put back.
const FILE_FEATURES = ['FILE_GENERATION', 'FILE_TRANSFORM'];

async function upsertFeatureRules(db, planId, features) {
  // No rule at all: a new plan, or one whose first run stopped before its rules were written.
  const { total } = await db.orm.public.PlanFeatureRule.where({ planId }).aggregate(
    (aggregate) => ({
      total: aggregate.count(),
    }),
  );
  const isFirstFill = total === 0;
  for (const [feature, rule] of Object.entries(features)) {
    if (!isFirstFill && FILE_FEATURES.includes(feature)) continue;
    await db.orm.public.PlanFeatureRule.createAndCount(
      [{ planId, feature, accessMode: rule.accessMode, limit: rule.limit, window: rule.window }],
      { onConflict: 'skip' },
    );
  }
}

async function run(db) {
  const report = { created: [], upgraded: [], preserved: [] };

  for (const definition of PLAN_CATALOG) {
    const existing = await db.orm.public.Plan.where({ slug: definition.slug }).first();
    let planId;

    if (!existing) {
      const created = await db.orm.public.Plan.create(
        planColumnValues({ slug: definition.slug, ...planColumns(definition) }),
      );
      planId = created.id;
      report.created.push(definition.slug);
    } else if (await isPreBillingRow(db, existing)) {
      // Still the untouched pre-billing baseline → safe to bring forward.
      // The length is the one column here an administrator may have changed
      // without moving the legacy fingerprint, so a stored value is kept.
      const trialDurationDays =
        definition.isTrial && existing.isTrial && existing.trialDurationDays !== null
          ? existing.trialDurationDays
          : definition.trialDurationDays;
      await db.orm.public.Plan.where({ id: existing.id }).updateFirst(
        planColumnValues({ ...planColumns(definition), trialDurationDays }),
      );
      planId = existing.id;
      report.upgraded.push(definition.slug);
    } else if (
      PLAN_CATALOG.some((plan) => plan.slug === existing.slug) &&
      existing.modelAccessMode === 'ALLOW_ALL' &&
      Array.isArray(existing.allowedCostClasses) &&
      existing.allowedCostClasses.length === 0 &&
      (
        await db.orm.public.PlanModelAccess.where({ planId: existing.id }).aggregate(
          (aggregate) => ({
            total: aggregate.count(),
          }),
        )
      ).total === 0
    ) {
      // Migrate the known built-in unrestricted model policy. Operator-edited
      // class lists and every explicit mode stay intact.
      await db.orm.public.Plan.where({ id: existing.id }).updateFirst({
        modelAccessMode: definition.modelAccessMode,
        allowedCostClasses: definition.allowedCostClasses,
      });
      planId = existing.id;
      report.upgraded.push(definition.slug);
    } else {
      // Administrator-edited. Add the billing columns it cannot have had before,
      // but leave every tunable value exactly as the administrator set it.
      await db.orm.public.Plan.where({ id: existing.id }).updateFirst({
        modelAccessMode: existing.modelAccessMode,
        weeklyTokenQuota:
          existing.weeklyTokenQuota === null ? definition.weeklyTokens : existing.weeklyTokenQuota,
      });
      planId = existing.id;
      report.preserved.push(definition.slug);
    }

    await upsertPrices(db, planId, definition);
    await upsertFeatureRules(db, planId, definition.features);
  }

  // Pre-billing manual assignments become MIGRATION grants. They are NOT
  // converted into paid subscriptions — fabricating a payment that never
  // happened would corrupt every revenue report downstream.
  report.migratedAssignments = await db.orm.public.UserPlanAssignment.where({
    grantType: 'FREE_DEFAULT',
  })
    .where((assignment) => assignment.plan.some((plan) => plan.slug.neq(FREE)))
    .updateAndCount({ grantType: 'MIGRATION', grantReason: 'Pre-billing manual plan assignment' });

  console.warn(
    `[seed] plan-catalog: created=${report.created.length} upgraded=${report.upgraded.length} ` +
      `preserved=${report.preserved.length} migratedAssignments=${report.migratedAssignments}`,
  );
  if (report.preserved.length > 0) {
    console.warn(
      `[seed] plan-catalog: kept administrator-edited values for ${report.preserved.join(', ')}`,
    );
  }
  return report;
}

module.exports = {
  name: 'plan-catalog',
  // v3: paid-only premium/ultra model classes. The migration only rewrites the
  // known built-in ALLOW_ALL + empty-class policy; explicit operator choices
  // are preserved by run().
  // v2: added the 9 orchestration-lab gates (definition.labs). Payload now
  // includes `labs` so a future change to the per-tier lab defaults is
  // detected by the checksum instead of silently not re-applying.
  //
  // The earlier PAYG allowance change used its own seeder because the catalog
  // upgrade path did not reach existing rows. This v3 bump has a dedicated,
  // guarded migration branch for built-in model access.
  //
  // Existing installs are migrated by plan-payg-allowance.seeder.js instead,
  // which targets rows still holding the OLD value so an operator's tuned
  // figure is never overwritten. The numbers in plan-catalog.json are for
  // FRESH installs, which take them through the create branch above.
  version: 3,
  payload: PLAN_CATALOG.map((plan) => ({
    slug: plan.slug,
    monthlyMinor: plan.monthlyMinor,
    yearlyMinor: plan.yearlyMinor,
    dailyTokens: plan.dailyTokens,
    weeklyTokens: plan.weeklyTokens,
    monthlyTokens: plan.monthlyTokens,
    labs: plan.labs,
    modelAccessMode: plan.modelAccessMode,
    allowedCostClasses: plan.allowedCostClasses,
    costCeiling: String(plan.monthlyCostCeilingMicroUsd),
  })),
  run,
  PLAN_CATALOG,
  matchesLegacyFingerprint,
  booleanProjections,
  labGateProjections,
  mediaGateProjections,
  pluginGateProjections,
  creditAllowanceProjection,
  threadAllowanceProjection,
  deepResearchProjection,
  computeDiscountedIntervalMinor,
};
