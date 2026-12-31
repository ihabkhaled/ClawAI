// Plain-JS seed so it runs in both dev (after `npm run build`) and prod
// without needing ts-node or the src/ tree. Imports the compiled Prisma
// client from dist/, where it lands in both modes after the build step.
//
// Idempotent: safe to run repeatedly. Seeds the two system roles + their
// permission grants, backfills roleId on existing users, and reconciles the
// configured immutable super administrator.
//
// Permission lists MUST stay in sync with
// src/common/constants/rbac.constants.ts (the typed source of truth). They are
// duplicated here as plain strings because this file runs under plain `node`
// in the prod image where the @claw/shared-types workspace isn't resolvable.

const { PrismaPg } = require('@prisma/adapter-pg');
const argon2 = require('argon2');
const path = require('path');
const { runVersionedSeeder } = require('./seed-runner.cjs');
const { reconcileExistingSuperAdmin } = require('./seed-super-admin.cjs');
const { reconcileRolePermissions } = require('./role-permission-reconcile.cjs');
const planCatalogSeeder = require('./seeders/plan-catalog.seeder.cjs');
const planPaygAllowanceSeeder = require('./seeders/plan-payg-allowance.seeder.cjs');
const planTeamDescriptionSeeder = require('./seeders/plan-team-description.seeder.cjs');
const creditPackagesSeeder = require('./seeders/credit-packages.seeder.cjs');
const planPaygPercentSeeder = require('./seeders/plan-payg-percent.seeder.cjs');
const planCallLimitsSeeder = require('./seeders/plan-call-limits.seeder.cjs');
const planDeepResearchAccessSeeder = require('./seeders/plan-deep-research-access.seeder.cjs');
const creditPackageRepricingSeeder = require('./seeders/credit-package-repricing.seeder.cjs');
const planQuarterlySemiannualPricingSeeder = require('./seeders/plan-quarterly-semiannual-pricing.seeder.cjs');
const planIntervalDiscountsSeeder = require('./seeders/plan-interval-discounts.seeder.cjs');
const abuseDefenseSeeder = require('./seeders/abuse-defense.seeder.cjs');
const priceVersionShares = require('./seeders/price-version-shares.seeder.cjs');

const { assertAdminPassword } = require('./admin-password.cjs');

const distPrismaPath = path.resolve(__dirname, '..', 'dist', 'generated', 'prisma');
const { PrismaClient } = require(distPrismaPath);

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@claw.local';
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

const ARGON2_MEMORY_COST = 65536;
const ARGON2_TIME_COST = 3;
const ARGON2_PARALLELISM = 4;

const ALL_PERMISSIONS = [
  'CHAT_USE',
  'CHAT_READ_OWN',
  'CHAT_DELETE_OWN',
  'MEMORY_USE',
  'MEMORY_READ_OWN',
  'MEMORY_CREATE_OWN',
  'MEMORY_UPDATE_OWN',
  'MEMORY_DELETE_OWN',
  'CONTEXT_PACK_READ_OWN',
  'CONTEXT_PACK_CREATE_OWN',
  'CONTEXT_PACK_UPDATE_OWN',
  'CONTEXT_PACK_DELETE_OWN',
  'WORKSPACE_VIEW',
  'WORKSPACE_APP_CONFIG_VIEW',
  'WORKSPACE_CONNECT_OWN',
  'WORKSPACE_READ_OWN',
  'WORKSPACE_SYNC_OWN',
  'WORKSPACE_ACTION_OWN',
  'MODEL_USE_ALLOWED',
  'ROUTER_USE',
  'COMPARE_USE',
  'JUDGE_USE',
  'CONSENSUS_MODE_USE',
  'ESCALATION_CHAIN_USE',
  'REPAIR_LAB_USE',
  'TASK_DECOMPOSER_USE',
  'BEST_OF_N_USE',
  'VERIFIER_USE',
  'PIPELINE_LAB_USE',
  'COST_ENSEMBLE_USE',
  'ROLE_PACK_USE',
  'FILES_USE',
  'RESEARCH_USE',
  'THREAD_GENERATION_USE',
  'THREAD_PUBLICATIONS_READ',
  'THREAD_PUBLICATIONS_CREATE',
  'THREAD_PUBLICATIONS_UPDATE',
  'THREAD_PUBLICATIONS_PUBLISH',
  'THREAD_PUBLICATIONS_MODERATE',
  'PLUGINS_USE',
  'PLUGINS_INSTALL',
  'PLUGINS_MANAGE_OWN_SERVERS',
  'PLUGINS_ADMIN',
  'AGENT_USE',
  'AGENT_TERMINAL_USE',
  'AGENT_CAPABILITIES_MANAGE',
  'AGENT_RECIPES_USE',
  'AGENT_MARKETPLACE_USE',
  'AGENT_ACTIVITY_VIEW',
  'AGENT_ACTIVITY_MEMORY_VIEW',
  'AGENT_REPOS_MANAGE',
  'WORKSPACE_AUTOMATIONS_VIEW',
  'WORKSPACE_INBOX_VIEW',
  'WORKSPACE_SEMANTIC_SEARCH_USE',
  'WORKSPACE_DIGEST_VIEW',
  'WORKSPACE_ACTIONS_VIEW',
  'WORKSPACE_APPROVALS_MANAGE',
  'WORKSPACE_AUTOMATION_PREFERENCES_MANAGE',
  'WORKSPACE_EMAIL_SIGNATURES_MANAGE',
  'WORKSPACE_EMAIL_TEMPLATES_MANAGE',
  'WORKSPACE_IMPL_HANDOFFS_VIEW',
  'WORKSPACE_GMAIL_VIEW',
  'WORKSPACE_JIRA_VIEW',
  'WORKSPACE_SOURCE_CONTROL_VIEW',
  'WORKSPACE_SLACK_VIEW',
  'WORKSPACE_DOCS_VIEW',
  'WORKSPACE_CONFLUENCE_VIEW',
  'WORKSPACE_FIGMA_VIEW',
  'WORKSPACE_WORKFLOWS_VIEW',
  'RESEARCH_PROVIDERS_MANAGE',
  'RESEARCH_RUNS_VIEW',
  'ROUTING_REPLAY_USE',
  'ROUTING_RECOVERY_USE',
  'ROUTING_ADAPTIVE_INSIGHTS_VIEW',
  'ROUTING_PLAYGROUND_USE',
  'MODELS_DISCOVERY_VIEW',
  'MODELS_LOCAL_FRONTIER_VIEW',
  'MODELS_CATALOG_VIEW',
  'VIEW_DASHBOARD',
  'ADMIN_USERS_MANAGE',
  'ADMIN_PLANS_MANAGE',
  'ADMIN_PERMISSIONS_MANAGE',
  'ADMIN_CONNECTORS_MANAGE',
  'ADMIN_ROUTING_MANAGE',
  'ADMIN_MODELS_MANAGE',
  'ADMIN_WORKSPACE_AUTOMATION_MANAGE',
  'ADMIN_SYSTEM_VIEW',
  'ADMIN_LOGS_VIEW',
  'ADMIN_WORKSPACES_VIEW',
  'ADMIN_USAGE_VIEW',
  'BILLING_CREDIT_TOPUP',
  'ADMIN_CREDIT_MANAGE',
  'ADMIN_SECURITY_WATCHDOG_MANAGE',
  'ADMIN_SETTINGS_MANAGE',
  'FEEDBACK_SUBMIT',
  'ADMIN_FEEDBACK_MANAGE',
  'LIVE_USE',
  'ADMIN_LIVE_MANAGE',
  'HIGHLIGHTS_USE',
  'ADMIN_HIGHLIGHTS_MANAGE',
];

// Minimal self-service surface for the USER system role (keep in sync with
// apps/claw-auth-service/src/common/constants/rbac.constants.ts).
const USER_DEFAULT_PERMISSIONS = [
  'CHAT_USE',
  'CHAT_READ_OWN',
  'CHAT_DELETE_OWN',
  'WORKSPACE_VIEW',
  'WORKSPACE_APP_CONFIG_VIEW',
  'WORKSPACE_CONNECT_OWN',
  'WORKSPACE_READ_OWN',
  'WORKSPACE_SYNC_OWN',
  'WORKSPACE_ACTION_OWN',
  'MODEL_USE_ALLOWED',
  'AGENT_USE',
  'RESEARCH_USE',
  'THREAD_GENERATION_USE',
  'THREAD_PUBLICATIONS_READ',
  'THREAD_PUBLICATIONS_CREATE',
  'THREAD_PUBLICATIONS_UPDATE',
  'THREAD_PUBLICATIONS_PUBLISH',
  'PLUGINS_USE',
  'PLUGINS_INSTALL',
  'PLUGINS_MANAGE_OWN_SERVERS',
  'COMPARE_USE',
  'JUDGE_USE',
  'FILES_USE',
  'CONSENSUS_MODE_USE',
  'ESCALATION_CHAIN_USE',
  'REPAIR_LAB_USE',
  'TASK_DECOMPOSER_USE',
  'BEST_OF_N_USE',
  'VERIFIER_USE',
  'PIPELINE_LAB_USE',
  'COST_ENSEMBLE_USE',
  'ROLE_PACK_USE',
  'FEEDBACK_SUBMIT',
  'LIVE_USE',
  'HIGHLIGHTS_USE',
  'BILLING_CREDIT_TOPUP',
  'WORKSPACE_AUTOMATIONS_VIEW',
  'WORKSPACE_INBOX_VIEW',
  'WORKSPACE_SEMANTIC_SEARCH_USE',
  'WORKSPACE_DIGEST_VIEW',
  'WORKSPACE_ACTIONS_VIEW',
  'WORKSPACE_APPROVALS_MANAGE',
  'WORKSPACE_AUTOMATION_PREFERENCES_MANAGE',
  'WORKSPACE_EMAIL_SIGNATURES_MANAGE',
  'WORKSPACE_EMAIL_TEMPLATES_MANAGE',
  'WORKSPACE_IMPL_HANDOFFS_VIEW',
  'WORKSPACE_GMAIL_VIEW',
  'WORKSPACE_JIRA_VIEW',
  'WORKSPACE_SOURCE_CONTROL_VIEW',
  'WORKSPACE_SLACK_VIEW',
  'WORKSPACE_DOCS_VIEW',
  'WORKSPACE_CONFLUENCE_VIEW',
  'WORKSPACE_FIGMA_VIEW',
  'WORKSPACE_WORKFLOWS_VIEW',
];

const SYSTEM_ROLES = [
  {
    slug: 'ADMIN',
    name: 'Administrator',
    description: 'Full platform access. Bypasses plan, quota and model gates.',
    permissions: ALL_PERMISSIONS,
  },
  {
    slug: 'USER',
    name: 'User',
    description: 'Self-service product access scoped to the user’s own data.',
    permissions: USER_DEFAULT_PERMISSIONS,
  },
];

// Default plans start in ALLOW_ALL via the schema default. Saving model access
// in the admin UI switches a plan to an explicit allow-list or deny-all mode.
const SYSTEM_PLANS = [
  {
    slug: 'free',
    name: 'Free',
    description: 'Free tier with compare mode and a daily token allowance.',
    displayOrder: 0,
    isDefault: true,
    dailyTokenQuota: 50000,
    allowCompareMode: true,
    allowJudgeMode: false,
    allowResearchMode: false,
    allowCriticReview: false,
    // ADR-122 media gates: free keeps the basics only.
    allowImageGeneration: false,
    allowHelperVision: false,
    allowTextToSpeech: false,
    maxVideoSeconds: 60,
    // Plugins and MCP: on for every plan; null = unlimited, 0 = disabled.
    allowPlugins: true,
    maxInstalledPlugins: 5,
    maxUserMcpServers: 0,
    maxPluginCallsPerDay: 20,
    // ADR-142: Free gets 10 requests per credit connector per month.
    creditConnectorFreeRequestsPerMonth: 10,
    creditConnectorFreeBudgetMicroUsd: 250000,
    creditConnectorFreeMaxModelOutputMicroUsd: 5000000,
    priceMonthly: 0,
  },
  {
    slug: 'pro',
    name: 'Pro',
    description: 'Higher quota, judge, critic and research modes.',
    displayOrder: 1,
    isDefault: false,
    dailyTokenQuota: 500000,
    allowCompareMode: true,
    allowJudgeMode: true,
    allowResearchMode: true,
    allowCriticReview: true,
    allowImageGeneration: true,
    allowHelperVision: true,
    allowTextToSpeech: true,
    maxVideoSeconds: 600,
    // Plugins and MCP: on for every plan; null = unlimited, 0 = disabled.
    allowPlugins: true,
    maxInstalledPlugins: 50,
    maxUserMcpServers: 10,
    maxPluginCallsPerDay: 1000,
    priceMonthly: 20,
  },
  {
    slug: 'team',
    name: 'Team',
    description: 'Large quota and all features.',
    displayOrder: 2,
    isDefault: false,
    dailyTokenQuota: 5000000,
    allowCompareMode: true,
    allowJudgeMode: true,
    allowResearchMode: true,
    allowCriticReview: true,
    allowImageGeneration: true,
    allowHelperVision: true,
    allowTextToSpeech: true,
    maxVideoSeconds: 600,
    // Plugins and MCP: on for every plan; null = unlimited, 0 = disabled.
    allowPlugins: true,
    maxInstalledPlugins: 100,
    maxUserMcpServers: 25,
    maxPluginCallsPerDay: 5000,
    priceMonthly: 50,
  },
];

const connectionString = process.env.AUTH_DATABASE_URL;
if (!connectionString) {
  throw new Error('AUTH_DATABASE_URL must be set when running prisma7 db seed');
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

async function upsertSystemPlan(def) {
  // Plans are ADMIN-tunable in /admin/plans (unlike system roles, which are
  // code-owned and reconciled every run). Seed only ever CREATES a plan that
  // doesn't exist yet — it must never overwrite an existing row's mutable
  // fields (dailyTokenQuota, allowCompareMode, allowJudgeMode, displayOrder,
  // pricing, name, description), or container restarts would clobber every
  // dashboard edit. Empty `update` makes the upsert a no-op on existing rows.
  return prisma.plan.upsert({
    where: { slug: def.slug },
    update: {},
    create: {
      slug: def.slug,
      name: def.name,
      description: def.description,
      displayOrder: def.displayOrder,
      isDefault: def.isDefault,
      isActive: true,
      isPublic: true,
      dailyTokenQuota: def.dailyTokenQuota,
      allowCompareMode: def.allowCompareMode,
      allowJudgeMode: def.allowJudgeMode,
      allowResearchMode: def.allowResearchMode,
      allowCriticReview: def.allowCriticReview,
      allowImageGeneration: def.allowImageGeneration,
      allowHelperVision: def.allowHelperVision,
      allowTextToSpeech: def.allowTextToSpeech,
      maxVideoSeconds: def.maxVideoSeconds,
      allowPlugins: def.allowPlugins,
      maxInstalledPlugins: def.maxInstalledPlugins,
      maxUserMcpServers: def.maxUserMcpServers,
      maxPluginCallsPerDay: def.maxPluginCallsPerDay,
      // Paid plans omit it: 0, so they never give provider spend away (ADR-142).
      creditConnectorFreeRequestsPerMonth: def.creditConnectorFreeRequestsPerMonth ?? 0,
      creditConnectorFreeBudgetMicroUsd: def.creditConnectorFreeBudgetMicroUsd ?? null,
      creditConnectorFreeMaxModelOutputMicroUsd:
        def.creditConnectorFreeMaxModelOutputMicroUsd ?? null,
      priceMonthly: def.priceMonthly,
      currency: 'USD',
    },
  });
}

async function upsertSystemRole(def) {
  const role = await prisma.role.upsert({
    where: { slug: def.slug },
    update: { name: def.name, description: def.description, isSystem: true },
    create: {
      slug: def.slug,
      name: def.name,
      description: def.description,
      isSystem: true,
      isAssignable: true,
    },
  });
  // ADD-ONLY by default, like seed-permissions.cjs and PermissionsSeederService.
  //
  // This used to remove every grant not in the seed definition on EVERY boot,
  // regardless of SEED_RECONCILE_PERMISSIONS. The admin roles matrix edits the
  // system User role and saves successfully - and the next restart silently
  // took those grants back. Measured 2026-09-19: an admin grant of MEMORY_USE
  // on User (53 grants) was logged "Reconciled role USER: +0 -9 (now 44)" by a
  // plain `docker restart`, so users lost memory and context packs again on
  // every deploy. Removing an admin's extras is the explicit, opt-in
  // SEED_RECONCILE_PERMISSIONS=true.
  //
  // The mirror of that bug: a default the admin REMOVED came back on the next
  // boot. A seed default is now added only if the role was never offered it
  // (Role.offeredPermissions).
  const hardReconcile =
    (process.env.SEED_RECONCILE_PERMISSIONS ?? 'false').toLowerCase() === 'true';
  const { added, removed, finalGrantCount } = await reconcileRolePermissions(prisma, {
    roleId: role.id,
    wanted: def.permissions,
    hardReconcile,
  });
  if (added.length > 0 || removed.length > 0) {
    console.warn(
      `Reconciled role ${def.slug}: +${added.length} -${removed.length} (now ${finalGrantCount} grants)`,
    );
  }
  return role;
}

async function seed() {
  // 1. System roles + grants (idempotent).
  const roleBySlug = {};
  for (const def of SYSTEM_ROLES) {
    roleBySlug[def.slug] = await upsertSystemRole(def);
  }

  // 2. Backfill roleId on any user that doesn't have one yet. ADMIN-enum users
  //    map to the ADMIN role; everyone else (USER/OPERATOR/VIEWER) maps to USER.
  const adminRoleId = roleBySlug['ADMIN'].id;
  const userRoleId = roleBySlug['USER'].id;
  const adminBackfill = await prisma.user.updateMany({
    where: { roleId: null, role: 'ADMIN' },
    data: { roleId: adminRoleId },
  });
  const userBackfill = await prisma.user.updateMany({
    where: { roleId: null, role: { not: 'ADMIN' } },
    data: { roleId: userRoleId },
  });
  if (adminBackfill.count + userBackfill.count > 0) {
    console.warn(`Backfilled roleId on ${adminBackfill.count + userBackfill.count} user(s)`);
  }

  // 3. System plans (idempotent) + backfill activePlanId on plan-less non-admin
  //    users to the default (Free) plan, with an ACTIVE assignment row.
  const planBySlug = {};
  for (const def of SYSTEM_PLANS) {
    planBySlug[def.slug] = await upsertSystemPlan(def);
  }

  // 3b. Versioned plan catalog (seven plans, versioned prices, quota ceilings,
  //     model-access policy, feature rules). Guarded by SeedExecution + an
  //     advisory lock, so it runs exactly once no matter how many replicas boot
  //     together or how often a container restarts.
  await runVersionedSeeder(prisma, planCatalogSeeder);

  // 3b-2. QUARTERLY/SEMIANNUAL PlanPriceVersion backfill for the 4-way
  //     checkout term selector, on installs where plan-catalog v2 already
  //     completed (so its own upsertPrices call never runs again). Must run
  //     right after planCatalogSeeder, since it depends on the plans existing
  //     and on each plan's active MONTHLY price. See the seeder file for why
  //     this could not be a plan-catalog version bump instead.
  await runVersionedSeeder(prisma, planQuarterlySemiannualPricingSeeder);

  // 3b-3. Term discounts: 10% quarterly / 15% semiannual / 20% yearly, derived
  //     from each plan's live MONTHLY price. Re-mints the longer-term versions
  //     the two seeders above created at their old figures (append-only: the old
  //     version is retired, never edited). MUST run after both of them.
  await runVersionedSeeder(prisma, planIntervalDiscountsSeeder);

  // 3c. PAYG credit allowances on EXISTING installs. Deliberately a separate
  //     seeder rather than a plan-catalog version bump: on an install where
  //     plan-catalog v2 has already run, every plan takes the else branch of
  //     its run() and only modelAccessMode is written, so a v3 bump would apply
  //     the new allowances to ZERO rows. This one targets the OLD value per
  //     column, so an administrator's tuned figure is preserved.
  await runVersionedSeeder(prisma, planPaygAllowanceSeeder);

  // 3c-2. Team plan description on EXISTING installs: text only, keyed on the
  //     old wording so an administrator's own text survives (REQ-POS-005).
  await runVersionedSeeder(prisma, planTeamDescriptionSeeder);

  // 3d. The five purchasable top-up packages and their first immutable price
  //     versions. Skips any package that already has an ACTIVE version, so an
  //     operator reprice through /admin/credit survives every restart.
  await runVersionedSeeder(prisma, creditPackagesSeeder);
  // Order matters: the percent seeder needs the plans, and the repricing
  // seeder needs the packages the one above creates.
  await runVersionedSeeder(prisma, planPaygPercentSeeder);
  await runVersionedSeeder(prisma, planCallLimitsSeeder);
  await runVersionedSeeder(prisma, creditPackageRepricingSeeder);

  // 3e. Abuse auto-suspension settings (visible, editable rows) and the device marks of accounts
  //     already banned for life (ADR-233). Creates only what is missing; edited values survive.
  await runVersionedSeeder(prisma, abuseDefenseSeeder);

  // 3e-2. The two Deep research plan facts (may start under the price policy, report retention). After the
  //     catalogue, so the plans exist; fills only empty columns, so an administrator's value survives.
  await runVersionedSeeder(prisma, planDeepResearchAccessSeeder);

  // 3f. The seeders above publish price versions without their frozen shares. Fills only empty ones.
  await priceVersionShares.run(prisma);

  const freePlanId = planBySlug['free'].id;
  const planless = await prisma.user.findMany({
    where: { activePlanId: null, role: { not: 'ADMIN' } },
    select: { id: true },
  });
  for (const u of planless) {
    await prisma.user.update({ where: { id: u.id }, data: { activePlanId: freePlanId } });
    await prisma.userPlanAssignment.create({
      data: { userId: u.id, planId: freePlanId, status: 'ACTIVE' },
    });
  }
  if (planless.length > 0) {
    console.warn(`Assigned ${planless.length} user(s) to the Free plan`);
  }

  // 4. Reconcile the configured immutable super administrator. This repairs
  // deployments seeded before isSuperAdmin was introduced while preserving an
  // already-established super administrator.
  const verifiedAt = new Date();
  const superAdminHandled = await reconcileExistingSuperAdmin({
    prisma,
    adminEmail: ADMIN_EMAIL,
    adminRoleId,
    verifiedAt,
  });
  if (superAdminHandled) {
    console.warn('Reconciled immutable super administrator.');
    return;
  }

  // No fallback: refuse to create an admin without an explicit, non-default, 12+ character password.
  assertAdminPassword(ADMIN_PASSWORD);

  const passwordHash = await argon2.hash(ADMIN_PASSWORD, {
    type: argon2.argon2id,
    memoryCost: ARGON2_MEMORY_COST,
    timeCost: ARGON2_TIME_COST,
    parallelism: ARGON2_PARALLELISM,
  });

  const admin = await prisma.user.create({
    data: {
      email: ADMIN_EMAIL,
      username: ADMIN_USERNAME,
      firstName: 'Claw',
      lastName: 'Administrator',
      passwordHash,
      role: 'ADMIN',
      roleId: adminRoleId,
      status: 'ACTIVE',
      mustChangePassword: true,
      isSuperAdmin: true,
      emailVerifiedAt: verifiedAt,
    },
  });

  console.warn(`Seeded default admin user: ${admin.email} (id: ${admin.id})`);
  console.warn('IMPORTANT: Change the admin password on first login.');
}

seed()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
