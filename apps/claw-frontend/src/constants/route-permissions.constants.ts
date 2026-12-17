import { Permission, PlanFeature } from '@/enums';
import type { RoutePermission } from '@/types';

import { ROUTES } from './routes.constants';

// Maps route prefixes to the Permission and/or PlanFeature required to view
// the page. Ordered LONGEST-PREFIX-FIRST so requiredRequirementForPath returns
// the most specific match. A route lacking any entry here is open to all
// authenticated users. The backend remains the authoritative enforcer — this
// only gates the UI. ADMIN bypasses every requirement.
export const ROUTE_PERMISSIONS: ReadonlyArray<RoutePermission> = [
  // Admin specific pages (MUST precede the /admin catch-all below).
  { prefix: ROUTES.ADMIN_USERS, permission: Permission.ADMIN_USERS_MANAGE },
  { prefix: ROUTES.ADMIN_FEEDBACK, permission: Permission.ADMIN_FEEDBACK_MANAGE },
  { prefix: ROUTES.ADMIN_PLUGINS, permission: Permission.PLUGINS_ADMIN },
  {
    prefix: ROUTES.ADMIN_AI_ACTION_POLICIES,
    permission: Permission.ADMIN_WORKSPACE_AUTOMATION_MANAGE,
  },
  {
    prefix: ROUTES.ADMIN_SUGGESTION_RULES,
    permission: Permission.ADMIN_WORKSPACE_AUTOMATION_MANAGE,
  },
  { prefix: ROUTES.ADMIN_WEBHOOK_DELIVERIES, permission: Permission.ADMIN_SYSTEM_VIEW },
  { prefix: ROUTES.ADMIN_DEPLOYMENT, permission: Permission.ADMIN_SYSTEM_VIEW },
  // Registry settings (ADR-295): reading a scope's definitions is ADMIN_SYSTEM_VIEW. Writing needs
  // ADMIN_SETTINGS_MANAGE, which the page checks before it shows an edit, reset or save control.
  { prefix: ROUTES.ADMIN_SETTINGS, permission: Permission.ADMIN_SYSTEM_VIEW },
  // Sign-up protection: GET /admin/settings is ADMIN_SYSTEM_VIEW. Saving needs the
  // PUT's own permission, which the page checks before enabling the button.
  { prefix: ROUTES.ADMIN_SECURITY_SIGNUP, permission: Permission.ADMIN_SYSTEM_VIEW },
  // Abuse protection (ADR-233): the same settings API, so the same two gates.
  { prefix: ROUTES.ADMIN_SECURITY_ABUSE, permission: Permission.ADMIN_SYSTEM_VIEW },
  // Security watchdog (apps/claw-security-watchdog): same read gate as every other admin security page.
  // Acknowledging an alert needs no extra permission, same as a webhook-delivery replay.
  // The prefix also gates every sub-route (/alerts, /events, /heartbeats, /insights, /actions).
  { prefix: ROUTES.ADMIN_SECURITY_WATCHDOG, permission: Permission.ADMIN_SYSTEM_VIEW },
  // Reuses the routing-service's existing ADMIN_ROUTING_MANAGE permission —
  // the router-configuration-admin API is gated by the same permission as
  // /routing itself (see ROUTES.ROUTING below), no new permission needed.
  // MUST precede ADMIN_SMART_ROUTER — it is a longer prefix under it, and the
  // list resolves longest-first. Gated on ADMIN_MODELS_MANAGE rather than the
  // parent's ADMIN_ROUTING_MANAGE so the UI matches what
  // /router-models/costs actually enforces; a routing manager without the
  // models permission would otherwise reach a page that 403s on every call.
  { prefix: ROUTES.ADMIN_MODEL_COSTS, permission: Permission.ADMIN_MODELS_MANAGE },
  { prefix: ROUTES.ADMIN_SMART_ROUTER, permission: Permission.ADMIN_ROUTING_MANAGE },
  { prefix: ROUTES.ADMIN_REFUNDS, permission: Permission.ADMIN_PLANS_MANAGE },
  { prefix: ROUTES.ADMIN_BILLING, permission: Permission.ADMIN_PLANS_MANAGE },
  { prefix: ROUTES.ADMIN_LIVE, permission: Permission.ADMIN_LIVE_MANAGE },
  { prefix: ROUTES.ADMIN_HIGHLIGHTS, permission: Permission.ADMIN_HIGHLIGHTS_MANAGE },
  // GET /files/admin/transcription-costs checks the same permission (and the admin role).
  { prefix: ROUTES.ADMIN_SPEECH_COSTS, permission: Permission.ADMIN_USAGE_VIEW },
  { prefix: ROUTES.ADMIN_PAYMENT_GATEWAYS, permission: Permission.ADMIN_PLANS_MANAGE },
  // What the admin/credit controller actually enforces (rules/71 pattern).
  { prefix: ROUTES.ADMIN_CREDIT, permission: Permission.ADMIN_CREDIT_MANAGE },
  { prefix: ROUTES.ADMIN_PLANS, permission: Permission.ADMIN_PLANS_MANAGE },
  { prefix: ROUTES.ADMIN_ROLES, permission: Permission.ADMIN_PERMISSIONS_MANAGE },
  { prefix: '/admin/usage', permission: Permission.ADMIN_USAGE_VIEW },

  // workspace sub-pages, each its own switch. Longest-prefix-first, so these
  // MUST precede the parent entry they sit under.
  { prefix: ROUTES.WORKSPACE_AUTOMATIONS, permission: Permission.WORKSPACE_AUTOMATIONS_VIEW },
  { prefix: ROUTES.WORKSPACE_INBOX, permission: Permission.WORKSPACE_INBOX_VIEW },
  {
    prefix: ROUTES.WORKSPACE_SEMANTIC_SEARCH,
    permission: Permission.WORKSPACE_SEMANTIC_SEARCH_USE,
  },
  { prefix: ROUTES.WORKSPACE_DIGEST, permission: Permission.WORKSPACE_DIGEST_VIEW },
  { prefix: ROUTES.WORKSPACE_ACTIONS, permission: Permission.WORKSPACE_ACTIONS_VIEW },
  { prefix: ROUTES.WORKSPACE_APPROVALS, permission: Permission.WORKSPACE_APPROVALS_MANAGE },
  {
    prefix: ROUTES.WORKSPACE_AUTOMATION_PREFERENCES,
    permission: Permission.WORKSPACE_AUTOMATION_PREFERENCES_MANAGE,
  },
  {
    prefix: ROUTES.WORKSPACE_EMAIL_SIGNATURES,
    permission: Permission.WORKSPACE_EMAIL_SIGNATURES_MANAGE,
  },
  {
    prefix: ROUTES.WORKSPACE_EMAIL_TEMPLATES,
    permission: Permission.WORKSPACE_EMAIL_TEMPLATES_MANAGE,
  },
  { prefix: ROUTES.WORKSPACE_IMPL_HANDOFFS, permission: Permission.WORKSPACE_IMPL_HANDOFFS_VIEW },
  { prefix: ROUTES.WORKSPACE_GMAIL, permission: Permission.WORKSPACE_GMAIL_VIEW },
  { prefix: ROUTES.WORKSPACE_JIRA, permission: Permission.WORKSPACE_JIRA_VIEW },
  { prefix: ROUTES.WORKSPACE_SOURCE_CONTROL, permission: Permission.WORKSPACE_SOURCE_CONTROL_VIEW },
  { prefix: ROUTES.WORKSPACE_SLACK, permission: Permission.WORKSPACE_SLACK_VIEW },
  { prefix: ROUTES.WORKSPACE_DOCS, permission: Permission.WORKSPACE_DOCS_VIEW },
  { prefix: ROUTES.WORKSPACE_CONFLUENCE, permission: Permission.WORKSPACE_CONFLUENCE_VIEW },
  { prefix: ROUTES.WORKSPACE_FIGMA, permission: Permission.WORKSPACE_FIGMA_VIEW },
  { prefix: ROUTES.WORKSPACE_WORKFLOWS, permission: Permission.WORKSPACE_WORKFLOWS_VIEW },

  // research sub-pages, each its own switch. Longest-prefix-first, so these
  // MUST precede the parent entry they sit under.
  { prefix: ROUTES.RESEARCH_PROVIDERS, permission: Permission.RESEARCH_PROVIDERS_MANAGE },
  // Platforms share the providers switch: research-service guards /research/platforms with it.
  { prefix: ROUTES.RESEARCH_PLATFORMS, permission: Permission.RESEARCH_PROVIDERS_MANAGE },
  // Research budgets share it too: research-service guards /research/governance with it.
  { prefix: ROUTES.RESEARCH_GOVERNANCE, permission: Permission.RESEARCH_PROVIDERS_MANAGE },
  // The Deep research dashboard: research-service guards /research/deep/admin with the same switch.
  { prefix: ROUTES.RESEARCH_DEEP_DASHBOARD, permission: Permission.RESEARCH_PROVIDERS_MANAGE },
  // The Deep research settings hub: the same admin switch (it also reads and writes /research/deep/admin).
  { prefix: ROUTES.RESEARCH_DEEP_SETTINGS, permission: Permission.RESEARCH_PROVIDERS_MANAGE },
  { prefix: ROUTES.RESEARCH_RUNS, permission: Permission.RESEARCH_RUNS_VIEW },

  // routing sub-pages, each its own switch. Longest-prefix-first, so these
  // MUST precede the parent entry they sit under.
  { prefix: ROUTES.ROUTING_REPLAY, permission: Permission.ROUTING_REPLAY_USE },
  { prefix: ROUTES.ROUTING_RECOVERY, permission: Permission.ROUTING_RECOVERY_USE },
  {
    prefix: ROUTES.ROUTING_ADAPTIVE_INSIGHTS,
    permission: Permission.ROUTING_ADAPTIVE_INSIGHTS_VIEW,
  },
  { prefix: ROUTES.ROUTING_PLAYGROUND, permission: Permission.ROUTING_PLAYGROUND_USE },

  // models sub-pages, each its own switch. Longest-prefix-first, so these
  // MUST precede the parent entry they sit under.
  { prefix: ROUTES.MODELS_DISCOVERY, permission: Permission.MODELS_DISCOVERY_VIEW },
  { prefix: ROUTES.MODELS_LOCAL_FRONTIER, permission: Permission.MODELS_LOCAL_FRONTIER_VIEW },

  // Agent sub-pages (MUST precede the bare /agent, which stays on AGENT_USE).
  //
  // Longest-prefix-first, and ACTIVITY_MEMORY before ACTIVITY: '/agent/activity'
  // is a prefix of '/agent/activity-memory', so the shorter one would otherwise
  // swallow it and gate the memory page on the wrong permission.
  //
  // All seven default OFF for the USER role — they are absent from
  // USER_DEFAULT_PERMISSIONS — and ON for ADMIN via ALL_PERMISSIONS. The
  // sidebar filters on this same table, so an ungranted role simply does not
  // see the entry.
  { prefix: ROUTES.AGENT_ACTIVITY_MEMORY, permission: Permission.AGENT_ACTIVITY_MEMORY_VIEW },
  { prefix: ROUTES.AGENT_ACTIVITY, permission: Permission.AGENT_ACTIVITY_VIEW },
  { prefix: ROUTES.AGENT_CAPABILITIES, permission: Permission.AGENT_CAPABILITIES_MANAGE },
  { prefix: ROUTES.AGENT_MARKETPLACE, permission: Permission.AGENT_MARKETPLACE_USE },
  { prefix: ROUTES.AGENT_RECIPES, permission: Permission.AGENT_RECIPES_USE },
  { prefix: ROUTES.AGENT_REPOS, permission: Permission.AGENT_REPOS_MANAGE },
  { prefix: ROUTES.AGENT_TERMINAL, permission: Permission.AGENT_TERMINAL_USE },
  { prefix: ROUTES.AGENT, permission: Permission.AGENT_USE },

  // Chat sub-pages (MUST precede the bare /chat which stays open).
  // Compare is PLAN-feature gated (allowCompareMode). Each of the 9
  // orchestration labs below has its OWN permission + plan-feature gate —
  // replaces the single coarse ROUTER_USE that used to cover all 9 with no
  // per-page or per-tier distinction (see Permission.ROUTER_USE for why that
  // enum member is kept, deprecated, rather than removed). None of these are
  // shared with the per-lane Judge or Critic toggles inside compare mode —
  // those keep their own plan-feature gates (allowJudgeMode /
  // allowCriticReview) and apply independently.
  { prefix: ROUTES.CHAT_COMPARE, feature: PlanFeature.ALLOW_COMPARE_MODE },
  {
    prefix: ROUTES.CHAT_VERIFY,
    permission: Permission.VERIFIER_USE,
    feature: PlanFeature.ALLOW_VERIFIER,
  },
  {
    prefix: ROUTES.CHAT_CONSENSUS,
    permission: Permission.CONSENSUS_MODE_USE,
    feature: PlanFeature.ALLOW_CONSENSUS_MODE,
  },
  {
    prefix: ROUTES.CHAT_ESCALATION,
    permission: Permission.ESCALATION_CHAIN_USE,
    feature: PlanFeature.ALLOW_ESCALATION_CHAIN,
  },
  {
    prefix: ROUTES.CHAT_REPAIR,
    permission: Permission.REPAIR_LAB_USE,
    feature: PlanFeature.ALLOW_REPAIR_LAB,
  },
  {
    prefix: ROUTES.CHAT_DECOMPOSE,
    permission: Permission.TASK_DECOMPOSER_USE,
    feature: PlanFeature.ALLOW_TASK_DECOMPOSER,
  },
  {
    prefix: ROUTES.CHAT_BEST_OF_N,
    permission: Permission.BEST_OF_N_USE,
    feature: PlanFeature.ALLOW_BEST_OF_N,
  },
  {
    prefix: ROUTES.CHAT_PIPELINE,
    permission: Permission.PIPELINE_LAB_USE,
    feature: PlanFeature.ALLOW_PIPELINE_LAB,
  },
  {
    prefix: ROUTES.CHAT_COST_ENSEMBLE,
    permission: Permission.COST_ENSEMBLE_USE,
    feature: PlanFeature.ALLOW_COST_ENSEMBLE,
  },
  {
    prefix: ROUTES.CHAT_ROLE_PACK,
    permission: Permission.ROLE_PACK_USE,
    feature: PlanFeature.ALLOW_ROLE_PACK,
  },

  // Background research (ADR-253). The page also needs the plan's research unlock and a
  // per-plan job row, both decided by research-service.
  { prefix: ROUTES.DEEP_RESEARCH, permission: Permission.RESEARCH_USE },

  // Top-level pages and admin landing catch-all.
  { prefix: ROUTES.DASHBOARD, permission: Permission.VIEW_DASHBOARD },
  // /live and /highlights have no entry on purpose (ADR-242): an account whose role or plan
  // no longer allows new work still manages what it made. Their navigation and buttons
  // follow `useFeatureAccess`, and every service decides again on each request.
  { prefix: ROUTES.CONNECTORS, permission: Permission.ADMIN_CONNECTORS_MANAGE },
  { prefix: ROUTES.ROUTING, permission: Permission.ADMIN_ROUTING_MANAGE },
  { prefix: ROUTES.MODELS, permission: Permission.MODELS_CATALOG_VIEW },
  { prefix: ROUTES.MEMORY, permission: Permission.MEMORY_USE },
  { prefix: ROUTES.CONTEXT, permission: Permission.CONTEXT_PACK_READ_OWN },
  { prefix: ROUTES.FILES, permission: Permission.FILES_USE },
  // Plugins and MCP: the permission AND the plan gate, like the orchestration labs.
  // The gate is ON for every plan including Free, so in practice this hides the
  // entry only from a role without PLUGINS_USE or a plan an admin switched it off for.
  {
    prefix: ROUTES.PLUGINS,
    permission: Permission.PLUGINS_USE,
    feature: PlanFeature.ALLOW_PLUGINS,
  },
  // The /research/* PAGES (providers + runs) are admin observability and
  // stay hidden from normal users — they have RESEARCH_USE so the in-chat /
  // in-compare research selector works against the backend, but the standalone
  // Research section in the sidebar is admin-only. Backend research endpoints
  // remain gated by RESEARCH_USE (the page's own data, plus chat-service
  // service-to-service calls from the compare ResearchEnricher).
  { prefix: '/research', permission: Permission.ADMIN_SYSTEM_VIEW },
  // Workspace pages.
  // - /workspace/sync-health = ADMIN observability dashboard, stays admin-only.
  // - /workspace/app-configs = browse the admin-created OAuth app configs
  //   (sanitised — no client secrets returned). Members need this page to
  //   discover which provider apps are ready to connect their own account
  //   against; the create/edit/delete buttons are still hidden from non-admins
  //   in the UI, and the backend mutations stay locked to ADMIN +
  //   ADMIN_WORKSPACE_AUTOMATION_MANAGE.
  // - /workspace = the landing page listing each user's own connectors +
  //   their Connect button — open to anyone with WORKSPACE_VIEW.
  //
  // The /workspace/app-configs entry MUST precede the bare /workspace entry
  // so longest-prefix-first resolution picks the more specific gate.
  { prefix: ROUTES.WORKSPACE_SYNC_HEALTH, permission: Permission.ADMIN_WORKSPACES_VIEW },
  {
    prefix: ROUTES.WORKSPACE_APP_CONFIGS,
    permission: Permission.WORKSPACE_APP_CONFIG_VIEW,
  },
  { prefix: ROUTES.WORKSPACE, permission: Permission.WORKSPACE_VIEW },
  // The usage pages under /observability read auth-service's
  // /admin/observability/* and audit-service's /usage/tracing, all gated on
  // ADMIN_USAGE_VIEW, so the UI gate is the same permission: SYSTEM_VIEW would
  // hand a usage viewer a 403 on a page the server would have answered. They
  // MUST precede the bare /observability entry (longest prefix first). The hub
  // (service status) and the failures page (audit /audits/failures) really are
  // system views and keep the parent entry.
  { prefix: ROUTES.OBSERVABILITY_USERS, permission: Permission.ADMIN_USAGE_VIEW },
  { prefix: ROUTES.OBSERVABILITY_PROVIDERS, permission: Permission.ADMIN_USAGE_VIEW },
  { prefix: ROUTES.OBSERVABILITY_MODELS, permission: Permission.ADMIN_USAGE_VIEW },
  { prefix: ROUTES.OBSERVABILITY_PLANS, permission: Permission.ADMIN_USAGE_VIEW },
  { prefix: ROUTES.OBSERVABILITY_SURFACES, permission: Permission.ADMIN_USAGE_VIEW },
  { prefix: ROUTES.OBSERVABILITY_CONSUMPTION, permission: Permission.ADMIN_USAGE_VIEW },
  { prefix: ROUTES.OBSERVABILITY_TRACING, permission: Permission.ADMIN_USAGE_VIEW },
  { prefix: ROUTES.OBSERVABILITY, permission: Permission.ADMIN_SYSTEM_VIEW },
  { prefix: ROUTES.AUDITS, permission: Permission.ADMIN_SYSTEM_VIEW },
  { prefix: ROUTES.LOGS, permission: Permission.ADMIN_LOGS_VIEW },
  { prefix: ROUTES.ADMIN, permission: Permission.ADMIN_USERS_MANAGE },
] as const;
