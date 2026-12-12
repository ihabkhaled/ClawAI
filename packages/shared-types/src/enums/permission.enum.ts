// Fixed permission catalog (Auth/RBAC/Plans flagship). Guards and UI reference
// these by name, so the catalog lives in code. The role→permission MAPPING is
// dynamic in the DB (RolePermission rows), editable by admins — only the set of
// possible permissions is fixed here.
export enum Permission {
  // Chat
  CHAT_USE = 'CHAT_USE',
  CHAT_READ_OWN = 'CHAT_READ_OWN',
  CHAT_DELETE_OWN = 'CHAT_DELETE_OWN',

  // Memory
  MEMORY_USE = 'MEMORY_USE',
  MEMORY_READ_OWN = 'MEMORY_READ_OWN',
  MEMORY_CREATE_OWN = 'MEMORY_CREATE_OWN',
  MEMORY_UPDATE_OWN = 'MEMORY_UPDATE_OWN',
  MEMORY_DELETE_OWN = 'MEMORY_DELETE_OWN',

  // Context packs
  CONTEXT_PACK_READ_OWN = 'CONTEXT_PACK_READ_OWN',
  CONTEXT_PACK_CREATE_OWN = 'CONTEXT_PACK_CREATE_OWN',
  CONTEXT_PACK_UPDATE_OWN = 'CONTEXT_PACK_UPDATE_OWN',
  CONTEXT_PACK_DELETE_OWN = 'CONTEXT_PACK_DELETE_OWN',

  // Workspace
  WORKSPACE_VIEW = 'WORKSPACE_VIEW',
  WORKSPACE_APP_CONFIG_VIEW = 'WORKSPACE_APP_CONFIG_VIEW',
  WORKSPACE_CONNECT_OWN = 'WORKSPACE_CONNECT_OWN',
  WORKSPACE_READ_OWN = 'WORKSPACE_READ_OWN',
  WORKSPACE_SYNC_OWN = 'WORKSPACE_SYNC_OWN',
  WORKSPACE_ACTION_OWN = 'WORKSPACE_ACTION_OWN',

  // Model / routing usage (plan-gated)
  MODEL_USE_ALLOWED = 'MODEL_USE_ALLOWED',
  // Deprecated: used to gate all 9 orchestration lab pages below as one
  // coarse permission. Kept (not removed) so any role an admin already
  // granted it to does not silently lose access — new code must use the
  // 9 granular *_USE permissions instead. Never grant this to new roles.
  ROUTER_USE = 'ROUTER_USE',
  COMPARE_USE = 'COMPARE_USE',
  JUDGE_USE = 'JUDGE_USE',

  // Advanced orchestration labs — one permission per page, each paired with
  // a matching Plan.allowXxx feature gate (see PlanFeatureGates). Replaces
  // the single coarse ROUTER_USE above.
  CONSENSUS_MODE_USE = 'CONSENSUS_MODE_USE',
  ESCALATION_CHAIN_USE = 'ESCALATION_CHAIN_USE',
  REPAIR_LAB_USE = 'REPAIR_LAB_USE',
  TASK_DECOMPOSER_USE = 'TASK_DECOMPOSER_USE',
  BEST_OF_N_USE = 'BEST_OF_N_USE',
  VERIFIER_USE = 'VERIFIER_USE',
  PIPELINE_LAB_USE = 'PIPELINE_LAB_USE',
  COST_ENSEMBLE_USE = 'COST_ENSEMBLE_USE',
  ROLE_PACK_USE = 'ROLE_PACK_USE',

  // Feature-page access (gate whole pages + their non-admin endpoints). These
  // let the role→permission matrix decide which product surfaces a role sees,
  // independently of the per-resource *_OWN write permissions above.
  FILES_USE = 'FILES_USE',
  RESEARCH_USE = 'RESEARCH_USE',
  AGENT_USE = 'AGENT_USE',

  // Threads generation and publication ownership. Public contribution and
  // moderation stay independent from the plan gate for generation.
  THREAD_GENERATION_USE = 'THREAD_GENERATION_USE',
  THREAD_PUBLICATIONS_READ = 'THREAD_PUBLICATIONS_READ',
  THREAD_PUBLICATIONS_CREATE = 'THREAD_PUBLICATIONS_CREATE',
  THREAD_PUBLICATIONS_UPDATE = 'THREAD_PUBLICATIONS_UPDATE',
  THREAD_PUBLICATIONS_PUBLISH = 'THREAD_PUBLICATIONS_PUBLISH',
  THREAD_PUBLICATIONS_MODERATE = 'THREAD_PUBLICATIONS_MODERATE',

  // Plugins and MCP. The first three are on by default for USER (the module is
  // on for every plan); PLUGINS_ADMIN is catalog, approvals and settings.
  PLUGINS_USE = 'PLUGINS_USE',
  PLUGINS_INSTALL = 'PLUGINS_INSTALL',
  PLUGINS_MANAGE_OWN_SERVERS = 'PLUGINS_MANAGE_OWN_SERVERS',
  PLUGINS_ADMIN = 'PLUGINS_ADMIN',

  // The coding agent's individual surfaces, so a role can be given the agent
  // without being given the terminal.
  //
  // AGENT_USE stays the gate on the agent itself and is unchanged — these are
  // ADDITIVE and default OFF for the USER role, which is why they are absent
  // from USER_DEFAULT_PERMISSIONS. ADMIN receives them through ALL_PERMISSIONS.
  //
  // A terminal that runs commands on a machine, a capability manifest that
  // decides what it may do, and a repository list are not the same risk as a
  // recipe list, so they are separate switches rather than one AGENT_MANAGE.
  AGENT_TERMINAL_USE = 'AGENT_TERMINAL_USE',
  AGENT_CAPABILITIES_MANAGE = 'AGENT_CAPABILITIES_MANAGE',
  AGENT_RECIPES_USE = 'AGENT_RECIPES_USE',
  AGENT_MARKETPLACE_USE = 'AGENT_MARKETPLACE_USE',
  AGENT_ACTIVITY_VIEW = 'AGENT_ACTIVITY_VIEW',
  AGENT_ACTIVITY_MEMORY_VIEW = 'AGENT_ACTIVITY_MEMORY_VIEW',
  AGENT_REPOS_MANAGE = 'AGENT_REPOS_MANAGE',

  // Workspace sub-pages. One switch per page so a role can be given
  // workspace access without being given all of it.
  WORKSPACE_AUTOMATIONS_VIEW = 'WORKSPACE_AUTOMATIONS_VIEW',
  WORKSPACE_INBOX_VIEW = 'WORKSPACE_INBOX_VIEW',
  WORKSPACE_SEMANTIC_SEARCH_USE = 'WORKSPACE_SEMANTIC_SEARCH_USE',
  WORKSPACE_DIGEST_VIEW = 'WORKSPACE_DIGEST_VIEW',
  WORKSPACE_ACTIONS_VIEW = 'WORKSPACE_ACTIONS_VIEW',
  WORKSPACE_APPROVALS_MANAGE = 'WORKSPACE_APPROVALS_MANAGE',
  WORKSPACE_AUTOMATION_PREFERENCES_MANAGE = 'WORKSPACE_AUTOMATION_PREFERENCES_MANAGE',
  WORKSPACE_EMAIL_SIGNATURES_MANAGE = 'WORKSPACE_EMAIL_SIGNATURES_MANAGE',
  WORKSPACE_EMAIL_TEMPLATES_MANAGE = 'WORKSPACE_EMAIL_TEMPLATES_MANAGE',
  WORKSPACE_IMPL_HANDOFFS_VIEW = 'WORKSPACE_IMPL_HANDOFFS_VIEW',
  WORKSPACE_GMAIL_VIEW = 'WORKSPACE_GMAIL_VIEW',
  WORKSPACE_JIRA_VIEW = 'WORKSPACE_JIRA_VIEW',
  WORKSPACE_SOURCE_CONTROL_VIEW = 'WORKSPACE_SOURCE_CONTROL_VIEW',
  WORKSPACE_SLACK_VIEW = 'WORKSPACE_SLACK_VIEW',
  WORKSPACE_DOCS_VIEW = 'WORKSPACE_DOCS_VIEW',
  WORKSPACE_CONFLUENCE_VIEW = 'WORKSPACE_CONFLUENCE_VIEW',
  WORKSPACE_FIGMA_VIEW = 'WORKSPACE_FIGMA_VIEW',
  WORKSPACE_WORKFLOWS_VIEW = 'WORKSPACE_WORKFLOWS_VIEW',

  // Research sub-pages. One switch per page so a role can be given
  // research access without being given all of it.
  RESEARCH_PROVIDERS_MANAGE = 'RESEARCH_PROVIDERS_MANAGE',
  RESEARCH_RUNS_VIEW = 'RESEARCH_RUNS_VIEW',

  // Routing sub-pages. One switch per page so a role can be given
  // routing access without being given all of it.
  ROUTING_REPLAY_USE = 'ROUTING_REPLAY_USE',
  ROUTING_RECOVERY_USE = 'ROUTING_RECOVERY_USE',
  ROUTING_ADAPTIVE_INSIGHTS_VIEW = 'ROUTING_ADAPTIVE_INSIGHTS_VIEW',
  ROUTING_PLAYGROUND_USE = 'ROUTING_PLAYGROUND_USE',

  // Models sub-pages. One switch per page so a role can be given
  // models access without being given all of it.
  MODELS_DISCOVERY_VIEW = 'MODELS_DISCOVERY_VIEW',
  MODELS_LOCAL_FRONTIER_VIEW = 'MODELS_LOCAL_FRONTIER_VIEW',
  MODELS_CATALOG_VIEW = 'MODELS_CATALOG_VIEW',
  VIEW_DASHBOARD = 'VIEW_DASHBOARD',

  // Admin
  ADMIN_USERS_MANAGE = 'ADMIN_USERS_MANAGE',
  ADMIN_PLANS_MANAGE = 'ADMIN_PLANS_MANAGE',
  ADMIN_PERMISSIONS_MANAGE = 'ADMIN_PERMISSIONS_MANAGE',
  ADMIN_CONNECTORS_MANAGE = 'ADMIN_CONNECTORS_MANAGE',
  ADMIN_ROUTING_MANAGE = 'ADMIN_ROUTING_MANAGE',
  ADMIN_MODELS_MANAGE = 'ADMIN_MODELS_MANAGE',
  ADMIN_WORKSPACE_AUTOMATION_MANAGE = 'ADMIN_WORKSPACE_AUTOMATION_MANAGE',
  ADMIN_SYSTEM_VIEW = 'ADMIN_SYSTEM_VIEW',
  ADMIN_LOGS_VIEW = 'ADMIN_LOGS_VIEW',
  ADMIN_WORKSPACES_VIEW = 'ADMIN_WORKSPACES_VIEW',
  ADMIN_USAGE_VIEW = 'ADMIN_USAGE_VIEW',

  // PAYG connector credit. TOPUP is a user permission (buying credit is a
  // normal account action); MANAGE is the operator side — granting credit,
  // adjusting a wallet and editing the package catalog all move money and are
  // separated from ADMIN_PLANS_MANAGE so a plan editor cannot mint balance.
  BILLING_CREDIT_TOPUP = 'BILLING_CREDIT_TOPUP',
  ADMIN_CREDIT_MANAGE = 'ADMIN_CREDIT_MANAGE',

  // Feedback / ticketing
  FEEDBACK_SUBMIT = 'FEEDBACK_SUBMIT',
  ADMIN_FEEDBACK_MANAGE = 'ADMIN_FEEDBACK_MANAGE',

  // Live Intelligence (ADR-221). LIVE_USE is granted to every signed-in role
  // (the plan's free monthly seconds and the PAYG meter do the per-tier
  // limiting); ADMIN_LIVE_MANAGE covers sources, capacity, policy and the
  // global provider budget, and is ADMIN-only.
  LIVE_USE = 'LIVE_USE',
  ADMIN_LIVE_MANAGE = 'ADMIN_LIVE_MANAGE',

  // Highlight Studio. HIGHLIGHTS_USE is granted to every signed-in role (the
  // policy's per-plan `enabled` flag does the tier gating and fails closed);
  // ADMIN_HIGHLIGHTS_MANAGE covers the policy, jobs and the YouTube OAuth app,
  // and is ADMIN-only.
  // HIGHLIGHTS_USE alone never opens the feature: it is re-added to every role
  // at each auth boot, so it cannot hide or switch the feature off. The server
  // checks the policy: featureEnabled=false or killSwitch blocks new work
  // (probe, estimate, create, resume, re-render, publish) with a 403, while a
  // user's own job reads, clip downloads and deletes stay allowed;
  // plans[slug].enabled=false blocks creating jobs only. The frontend shows the
  // nav and the routes only with HIGHLIGHTS_USE and config.featureAvailable.
  HIGHLIGHTS_USE = 'HIGHLIGHTS_USE',
  ADMIN_HIGHLIGHTS_MANAGE = 'ADMIN_HIGHLIGHTS_MANAGE',

  // Security Watchdog (self-hosted intrusion/anomaly watchdog service,
  // 2026-12-05). Covers its AI-analysis model-role config, the self-protection
  // heartbeat display, the Postgres row-level flagging toggle and the
  // auto-action toggle. ADMIN-only — there is no non-admin use of this surface.
  ADMIN_SECURITY_WATCHDOG_MANAGE = 'ADMIN_SECURITY_WATCHDOG_MANAGE',

  // Rule 76: writing an admin-tunable registry setting (reading is ADMIN_SYSTEM_VIEW). ADMIN-only.
  ADMIN_SETTINGS_MANAGE = 'ADMIN_SETTINGS_MANAGE',
}
