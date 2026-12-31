export const queryKeys = {
  billing: {
    all: ['billing'] as const,
    plans: () => [...queryKeys.billing.all, 'plans'] as const,
    current: () => [...queryKeys.billing.all, 'current'] as const,
    usage: () => [...queryKeys.billing.all, 'usage'] as const,
    invoices: () => [...queryKeys.billing.all, 'invoices'] as const,
    paymentMethods: () => [...queryKeys.billing.all, 'payment-methods'] as const,
    gateways: () => [...queryKeys.billing.all, 'gateways'] as const,
    checkoutSession: (id: string) => [...queryKeys.billing.all, 'checkout', id] as const,
  },
  // Pay-as-you-go connector credit. A namespace of its own rather than a branch
  // of `billing`, because the wallet is owned by auth-service and a top-up
  // completing must invalidate both — collapsing them would hide which service
  // a stale balance actually came from.
  credit: {
    all: ['credit'] as const,
    wallet: () => [...queryKeys.credit.all, 'wallet'] as const,
    ledger: () => [...queryKeys.credit.all, 'ledger'] as const,
    packages: () => [...queryKeys.credit.all, 'packages'] as const,
    notice: () => [...queryKeys.credit.all, 'notice'] as const,
    pricingStage: () => [...queryKeys.credit.all, 'pricing-stage'] as const,
  },
  notifications: {
    all: ['notifications'] as const,
    unread: () => [...queryKeys.notifications.all, 'unread'] as const,
    list: () => [...queryKeys.notifications.all, 'list'] as const,
    preferences: () => [...queryKeys.notifications.all, 'preferences'] as const,
    pushConfig: () => [...queryKeys.notifications.all, 'push-config'] as const,
  },
  adminCredit: {
    all: ['adminCredit'] as const,
    wallet: (userId: string) => [...queryKeys.adminCredit.all, 'wallet', userId] as const,
    packages: () => [...queryKeys.adminCredit.all, 'packages'] as const,
  },
  auth: {
    me: ['auth', 'me'] as const,
    emailChange: ['auth', 'email-change'] as const,
    // Which bot checks sign-up / a challenged sign-in must carry. Public, no user in the key.
    botCheckConfig: ['auth', 'bot-check', 'config'] as const,
  },
  threadPublications: {
    all: ['thread-publications'] as const,
    /** The public page of one publication; the comment and reaction keys sit under it. */
    publicPage: (slug: string) => [...queryKeys.threadPublications.all, 'public', slug] as const,
    // One entry per language: a translated copy is a different article body (ADR-217).
    publicArticle: (slug: string, lang: string | null) =>
      [...queryKeys.threadPublications.publicPage(slug), 'article', lang ?? 'source'] as const,
    comments: (slug: string) =>
      [...queryKeys.threadPublications.publicPage(slug), 'comments'] as const,
    reactions: (slug: string) =>
      [...queryKeys.threadPublications.publicPage(slug), 'reactions'] as const,
    /** Whether the signed-in reader owns this Thread, and how many suggestions wait. */
    viewer: (slug: string) => [...queryKeys.threadPublications.publicPage(slug), 'viewer'] as const,
    /** The credit line: people whose suggestion was accepted or applied. */
    credits: (slug: string) =>
      [...queryKeys.threadPublications.publicPage(slug), 'credits'] as const,
    /** The signed-in person's own suggestions on other people's Threads. */
    myChangeRequests: () => [...queryKeys.threadPublications.all, 'my-change-requests'] as const,
  },
  threads: {
    all: ['threads'] as const,
    lists: () => [...queryKeys.threads.all, 'list'] as const,
    list: (filters: Record<string, unknown>) => [...queryKeys.threads.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.threads.all, 'detail', id] as const,
    // `page` is an opaque cache-slot tag, not a server page number — the
    // messages endpoint takes a cursor (`before`), not a page. The nine
    // orchestration poll hooks all pass `1` here purely to give each one its
    // own isolated single-fetch cache entry, separate from the infinite list
    // below; none of them forward this value to the request itself.
    messages: (threadId: string, page?: number) =>
      [...queryKeys.threads.all, 'messages', threadId, page] as const,
    messagesInfinite: (threadId: string) =>
      [...queryKeys.threads.all, 'messages-infinite', threadId] as const,
    /**
     * Every paginated view of one thread's messages, for invalidation.
     *
     * `messages(id)` and `messages(id, 1)` are DIFFERENT keys — the page number
     * is the fourth element, so `[...,'messages',id,undefined]` does not
     * prefix-match `[...,'messages',id,1]`. Three mutations invalidated the
     * former while the orchestration pages query the latter, so they matched
     * nothing at all. This three-element prefix matches every page.
     *
     * It does NOT match `messagesInfinite`, which is a separate namespace by
     * design. Anything that changes a thread's messages must invalidate both —
     * see `invalidateThreadMessages`.
     */
    messagesAnyPage: (threadId: string) =>
      [...queryKeys.threads.all, 'messages', threadId] as const,
    search: (threadId: string, term: string) =>
      [...queryKeys.threads.all, 'search', threadId, term] as const,
    /** Under `threads.all`, so a branch mutation's invalidation refreshes it. */
    lineage: (threadId: string) => [...queryKeys.threads.all, 'lineage', threadId] as const,
    listInfinite: (filters: Record<string, unknown>) =>
      [...queryKeys.threads.lists(), 'infinite', filters] as const,
  },
  answerPictures: {
    all: ['answer-pictures'] as const,
    settings: () => [...queryKeys.answerPictures.all, 'settings'] as const,
    answer: (messageId: string) => [...queryKeys.answerPictures.all, 'answer', messageId] as const,
  },
  connectors: {
    all: ['connectors'] as const,
    lists: () => [...queryKeys.connectors.all, 'list'] as const,
    list: (filters: Record<string, unknown>) => [...queryKeys.connectors.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.connectors.all, 'detail', id] as const,
    models: (id: string) => [...queryKeys.connectors.all, 'models', id] as const,
    availableModels: () => [...queryKeys.connectors.all, 'available-models'] as const,
    modelVisibility: (provider: string, modelKey: string) =>
      [...queryKeys.connectors.all, 'model-visibility', provider, modelKey] as const,
  },
  models: {
    all: ['models'] as const,
  },
  routing: {
    config: ['routing', 'config'] as const,
    policies: {
      all: ['routing', 'policies'] as const,
      lists: () => [...queryKeys.routing.policies.all, 'list'] as const,
      list: (filters: Record<string, unknown>) =>
        [...queryKeys.routing.policies.lists(), filters] as const,
    },
    decisions: {
      all: ['routing', 'decisions'] as const,
      byThread: (threadId: string) => [...queryKeys.routing.decisions.all, threadId] as const,
      detail: (id: string) => [...queryKeys.routing.decisions.all, 'detail', id] as const,
    },
    recovery: (limit: number) => ['routing', 'recovery', limit] as const,
    modelSizes: () => ['routing', 'model-sizes'] as const,
    playgroundSemantic: ['routing', 'playground', 'semantic'] as const,
  },
  localModels: {
    all: ['localModels'] as const,
    lists: () => [...queryKeys.localModels.all, 'list'] as const,
  },
  runtimes: {
    all: ['runtimes'] as const,
  },
  clientLogs: {
    all: ['clientLogs'] as const,
    lists: () => [...queryKeys.clientLogs.all, 'list'] as const,
    list: (params: Record<string, unknown>) => [...queryKeys.clientLogs.lists(), params] as const,
    stats: ['clientLogs', 'stats'] as const,
  },
  serverLogs: {
    all: ['serverLogs'] as const,
    lists: () => [...queryKeys.serverLogs.all, 'list'] as const,
    list: (params: Record<string, unknown>) => [...queryKeys.serverLogs.lists(), params] as const,
    stats: ['serverLogs', 'stats'] as const,
  },
  audits: {
    all: ['audits'] as const,
    lists: () => [...queryKeys.audits.all, 'list'] as const,
    list: (params: Record<string, unknown>) => [...queryKeys.audits.lists(), params] as const,
    stats: ['audits', 'stats'] as const,
  },
  usage: {
    all: ['usage'] as const,
    lists: () => [...queryKeys.usage.all, 'list'] as const,
    list: (params: Record<string, unknown>) => [...queryKeys.usage.lists(), params] as const,
    summary: ['usage', 'summary'] as const,
    cost: ['usage', 'cost'] as const,
    latency: ['usage', 'latency'] as const,
  },
  // Admin sessions (ADR-204): one user's logins, keyed by user, state filter and page.
  adminSessions: {
    all: ['admin', 'sessions'] as const,
    user: (userId: string) => ['admin', 'sessions', userId] as const,
    list: (userId: string, state: string, page: number, pageSize: number) =>
      ['admin', 'sessions', userId, state, page, pageSize] as const,
  },
  admin: {
    users: ['admin', 'users'] as const,
    // Online-now / active-24h / banned-now counters on the admin users page.
    presenceSummary: ['admin', 'users', 'presence-summary'] as const,
    // Per-user detail panels opened from a users-table row. Keyed by user id so
    // opening the modal on a second user cannot serve the first user's cache.
    userUsageStatistics: (userId: string) =>
      ['admin', 'users', 'usage-statistics', userId] as const,
    // Models/tools/credit-connector breakdown, keyed by user AND preset so a
    // period switch never serves another period's figures.
    userUsageBreakdown: (userId: string, preset: string) =>
      ['admin', 'users', 'usage-breakdown', userId, preset] as const,
    // Platform-wide analytics. The key holds the SELECTION, not the computed
    // dates: each refetch rebuilds the window from the current time.
    usageAnalytics: (selection: Record<string, unknown>, userId: string) =>
      ['admin', 'usage-analytics', selection, userId] as const,
    userPlanOverview: (userId: string) => ['admin', 'users', 'plan-overview', userId] as const,
    userSubscriptionStatistics: (userId: string) =>
      ['admin', 'users', 'subscription-statistics', userId] as const,
    // Accounts sharing this user's device or sign-up network (anti-abuse, 2026-11-27).
    userLinkedAccounts: (userId: string) => ['admin', 'users', 'linked-accounts', userId] as const,
    // One account's automatic suspensions and stored abuse signals (ADR-233).
    userAbuse: (userId: string) => ['admin', 'users', 'abuse', userId] as const,
    // Every SystemSetting row; the Sign-up protection page reads its security.* keys from it.
    systemSettings: ['admin', 'system-settings'] as const,
    // The generic registry settings of one service scope (ADR-295), and one key's change history.
    registrySettings: (scope: string) => ['admin', 'registry-settings', scope] as const,
    registrySettingHistory: (scope: string, key: string) =>
      ['admin', 'registry-settings', scope, 'history', key] as const,
    // What is really in force on sign-up: captcha keys from a saved setting OR the
    // server environment, and the built-in throwaway-list size. Refreshed on save.
    signupProtectionStatus: ['admin', 'signup-protection', 'status'] as const,
    // The page's address check, keyed by the value checked. Every save makes them
    // all stale, since the answer reflects the saved settings.
    signupEmailChecks: ['admin', 'signup-protection', 'email-check'] as const,
    signupEmailCheck: (value: string) =>
      ['admin', 'signup-protection', 'email-check', value] as const,
    // Providers chat-service's credit breaker is skipping (ADR-125 addendum).
    providerBreakers: ['admin', 'provider-breakers'] as const,
  },
  // Admin Observability explorer. Keys hold the SELECTION (preset, filters), not
  // computed dates, so each refetch rebuilds the window from the current time.
  observabilityExplorer: {
    all: ['observability-explorer'] as const,
    users: (scope: unknown, list: unknown) =>
      ['observability-explorer', 'users', scope, list] as const,
    leaderboard: (scope: unknown, list: unknown) =>
      ['observability-explorer', 'leaderboard', scope, list] as const,
    timeseries: (scope: unknown, userId: string) =>
      ['observability-explorer', 'timeseries', scope, userId] as const,
    clients: (scope: unknown, provider: string | null) =>
      ['observability-explorer', 'clients', scope, provider] as const,
    userDetail: (userId: string, scope: unknown) =>
      ['observability-explorer', 'user', userId, scope] as const,
    userRequests: (userId: string, scope: unknown, list: unknown) =>
      ['observability-explorer', 'user-requests', userId, scope, list] as const,
    filterOptions: (scope: unknown) => ['observability-explorer', 'filter-options', scope] as const,
    health: (scope: unknown) => ['observability-explorer', 'health', scope] as const,
    overview: (scope: unknown, top: number) =>
      ['observability-explorer', 'overview', scope, top] as const,
    entities: (kind: string, scope: unknown, list: unknown) =>
      ['observability-explorer', 'entities', kind, scope, list] as const,
    entityDetail: (kind: string, scope: unknown, id: unknown) =>
      ['observability-explorer', 'entity-detail', kind, scope, id] as const,
    failures: (query: unknown) => ['observability-explorer', 'failures', query] as const,
    tracing: (query: unknown) => ['observability-explorer', 'tracing', query] as const,
  },
  adminPlans: {
    all: ['adminPlans'] as const,
    lists: () => [...queryKeys.adminPlans.all, 'list'] as const,
    priceNotice: () => [...queryKeys.adminPlans.all, 'price-notice'] as const,
    affordability: (rule: string) => [...queryKeys.adminPlans.all, 'affordability', rule] as const,
    detail: (id: string) => [...queryKeys.adminPlans.all, 'detail', id] as const,
    users: (id: string) => [...queryKeys.adminPlans.all, 'users', id] as const,
    prices: (id: string) => [...queryKeys.adminPlans.all, 'prices', id] as const,
    intervalPricing: (id: string) => [...queryKeys.adminPlans.all, 'interval-pricing', id] as const,
  },
  adminRefunds: {
    all: ['adminRefunds'] as const,
    gatewayState: (refundId: string) =>
      [...queryKeys.adminRefunds.all, 'gateway-state', refundId] as const,
    refundableTransactions: () =>
      [...queryKeys.adminRefunds.all, 'refundable-transactions'] as const,
    topupTransactions: (page: number, limit: number) =>
      [...queryKeys.adminRefunds.all, 'topup-transactions', page, limit] as const,
  },
  adminBilling: {
    all: ['adminBilling'] as const,
    dashboard: () => ['adminBilling', 'dashboard'] as const,
    priceVersionCounts: (planId: string) =>
      ['adminBilling', 'price-version-counts', planId] as const,
  },
  myUsage: {
    byClient: ['my-usage', 'by-client'] as const,
  },
  adminDeployment: {
    all: ['adminDeployment'] as const,
    status: () => ['adminDeployment', 'status'] as const,
    run: () => ['adminDeployment', 'run'] as const,
  },
  adminGateways: {
    all: ['adminGateways'] as const,
  },
  publicPricing: {
    all: ['publicPricing'] as const,
    catalog: () => ['publicPricing', 'catalog'] as const,
  },
  adminRoles: {
    all: ['adminRoles'] as const,
    lists: () => [...queryKeys.adminRoles.all, 'list'] as const,
    detail: (id: string) => [...queryKeys.adminRoles.all, 'detail', id] as const,
    permissions: () => [...queryKeys.adminRoles.all, 'permissions'] as const,
  },
  myEntitlements: {
    all: ['myEntitlements'] as const,
  },
  memory: {
    all: ['memory'] as const,
    lists: () => [...queryKeys.memory.all, 'list'] as const,
    list: (filters: Record<string, unknown>) => [...queryKeys.memory.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.memory.all, 'detail', id] as const,
    search: (query: string) => [...queryKeys.memory.all, 'search', query] as const,
    audit: (memoryId: string) => [...queryKeys.memory.all, 'audit', memoryId] as const,
    auditAll: () => [...queryKeys.memory.all, 'audit', 'all'] as const,
    usage: (memoryId: string) => [...queryKeys.memory.all, 'usage', memoryId] as const,
    suggestions: (filters: Record<string, unknown>) =>
      [...queryKeys.memory.all, 'suggestions', filters] as const,
    preferences: () => [...queryKeys.memory.all, 'preferences'] as const,
  },
  contextPacks: {
    all: ['contextPacks'] as const,
    lists: () => [...queryKeys.contextPacks.all, 'list'] as const,
    detail: (id: string) => [...queryKeys.contextPacks.all, 'detail', id] as const,
    versions: (id: string) => [...queryKeys.contextPacks.all, 'versions', id] as const,
    versionDiff: (id: string, fromV: number, toV: number) =>
      [...queryKeys.contextPacks.all, 'diff', id, fromV, toV] as const,
    templates: (category?: string) =>
      [...queryKeys.contextPacks.all, 'templates', category ?? 'all'] as const,
  },
  contextReceipts: {
    all: ['contextReceipts'] as const,
    byMessage: (messageId: string) =>
      [...queryKeys.contextReceipts.all, 'message', messageId] as const,
    preview: (threadId: string, draftHash: string) =>
      [...queryKeys.contextReceipts.all, 'preview', threadId, draftHash] as const,
  },
  chat: {
    all: ['chat'] as const,
    fileDelivery: (messageId: string) =>
      [...queryKeys.chat.all, 'file-delivery', messageId] as const,
    // Which models the user's plan lets them pick. Changes with the plan and the catalogue.
    modelAccess: (catalogueKey: string) =>
      [...queryKeys.chat.all, 'model-access', catalogueKey] as const,
    modelAccessAll: () => [...queryKeys.chat.all, 'model-access'] as const,
    localModelAccess: () => [...queryKeys.chat.all, 'local-model-access'] as const,
    effortOptions: (provider: string, model: string) =>
      [...queryKeys.chat.all, 'effort-options', provider, model] as const,
  },
  // Read aloud (text-to-speech, multimodal batch 9). `availability` is ONE
  // query for the whole page — every bubble reads the same entry. `synthesize`
  // is a MUTATION key (the POST that starts a reading), so the player can find
  // the button's request through useMutationState without prop-drilling;
  // `state` is the progressive job's state (seeded by that POST, then polled
  // while GENERATING); `player` holds the per-message open flag in the cache
  // instead of module-level state.
  // One video project's card (price, steps, shots, final file): polled while it runs, never while it waits for Start.
  videoProjects: {
    all: ['videoProjects'] as const,
    detail: (projectId: string) => [...queryKeys.videoProjects.all, 'detail', projectId] as const,
  },
  speech: {
    all: ['speech'] as const,
    availability: () => [...queryKeys.speech.all, 'availability'] as const,
    synthesize: (messageId: string) => [...queryKeys.speech.all, 'synthesize', messageId] as const,
    state: (messageId: string) => [...queryKeys.speech.all, 'state', messageId] as const,
    player: (messageId: string) => [...queryKeys.speech.all, 'player', messageId] as const,
  },
  files: {
    all: ['files'] as const,
    lists: () => [...queryKeys.files.all, 'list'] as const,
    list: (filters: Record<string, unknown>) => [...queryKeys.files.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.files.all, 'detail', id] as const,
    chunks: (id: string) => [...queryKeys.files.all, 'chunks', id] as const,
    thumbnail: (id: string) => [...queryKeys.files.all, 'thumbnail', id] as const,
    archiveEntries: (id: string) => [...queryKeys.files.all, 'archive-entries', id] as const,
  },
  health: {
    all: ['health'] as const,
    aggregated: ['health', 'aggregated'] as const,
    status: ['health', 'status'] as const,
  },
  dashboard: {
    all: ['dashboard'] as const,
    stats: ['dashboard', 'stats'] as const,
  },
  catalog: {
    all: ['catalog'] as const,
    lists: () => [...queryKeys.catalog.all, 'list'] as const,
    list: (filters: Record<string, unknown>) => [...queryKeys.catalog.lists(), filters] as const,
    listInfinite: (filters: Record<string, unknown>) =>
      [...queryKeys.catalog.lists(), 'infinite', filters] as const,
    detail: (id: string) => [...queryKeys.catalog.all, 'detail', id] as const,
  },
  pullJobs: {
    all: ['pullJobs'] as const,
  },
  workspaceProviders: {
    all: ['workspaceProviders'] as const,
    catalog: () => ['workspaceProviders', 'catalog'] as const,
    detail: (provider: string) => ['workspaceProviders', 'detail', provider] as const,
  },
  workspaceProviderAppConfigs: {
    all: ['workspaceProviderAppConfigs'] as const,
    list: (provider?: string) =>
      ['workspaceProviderAppConfigs', 'list', provider ?? 'all'] as const,
    detail: (id: string) => ['workspaceProviderAppConfigs', 'detail', id] as const,
  },
  workspaceChainTemplates: {
    all: ['workspaceChainTemplates'] as const,
  },
  workspaceChains: {
    all: ['workspaceChains'] as const,
    runs: (chainId: string) => ['workspaceChains', chainId, 'runs'] as const,
  },
  discovery: {
    all: ['discovery'] as const,
    sources: {
      all: ['discovery', 'sources'] as const,
      detail: (id: string) => ['discovery', 'sources', id] as const,
    },
    runs: {
      all: ['discovery', 'runs'] as const,
      list: (filters: Record<string, unknown>) => ['discovery', 'runs', 'list', filters] as const,
      detail: (id: string) => ['discovery', 'runs', id] as const,
    },
    candidates: {
      all: ['discovery', 'candidates'] as const,
      list: (filters: Record<string, unknown>) =>
        ['discovery', 'candidates', 'list', filters] as const,
    },
    packs: {
      all: ['discovery', 'packs'] as const,
    },
  },
  replay: {
    all: ['replay'] as const,
    runs: {
      all: () => ['replay', 'runs'] as const,
      cases: (runId: string) => ['replay', 'runs', runId, 'cases'] as const,
      compare: (runId1: string, runId2: string) =>
        ['replay', 'runs', 'compare', runId1, runId2] as const,
      list: (params?: Record<string, unknown>) => ['replay', 'runs', 'list', params] as const,
      suspicious: (runId: string) => ['replay', 'runs', runId, 'suspicious'] as const,
    },
  },
  adaptiveLearning: {
    all: ['adaptive-learning'] as const,
    insights: (windowDays: number) => ['adaptive-learning', 'insights', windowDays] as const,
  },
  workspaceConnectors: {
    all: ['workspaceConnectors'] as const,
    lists: () => [...queryKeys.workspaceConnectors.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.workspaceConnectors.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.workspaceConnectors.all, 'detail', id] as const,
    syncRuns: (id: string) => [...queryKeys.workspaceConnectors.all, 'syncRuns', id] as const,
    healthEvents: (id: string) =>
      [...queryKeys.workspaceConnectors.all, 'healthEvents', id] as const,
  },
  fileSends: {
    all: ['fileSends'] as const,
    receipt: (requestId: string) => [...queryKeys.fileSends.all, requestId] as const,
  },
  workspaceSyncHealth: {
    all: ['workspaceSyncHealth'] as const,
    dashboard: () => [...queryKeys.workspaceSyncHealth.all, 'dashboard'] as const,
  },
  automationPreferences: {
    all: ['automationPreferences'] as const,
    list: () => [...queryKeys.automationPreferences.all, 'list'] as const,
  },
  workspaceInbox: {
    all: ['workspaceInbox'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.workspaceInbox.all, 'list', filters] as const,
  },
  workspaceSemanticSearch: {
    all: ['workspaceSemanticSearch'] as const,
    query: (q: string) => [...queryKeys.workspaceSemanticSearch.all, q] as const,
  },
  workspaceDigest: {
    all: ['workspaceDigest'] as const,
    today: () => [...queryKeys.workspaceDigest.all, 'today'] as const,
    list: (scope: string) => [...queryKeys.workspaceDigest.all, 'list', scope] as const,
    preferences: () => [...queryKeys.workspaceDigest.all, 'preferences'] as const,
  },
  implHandoffs: {
    all: ['implHandoffs'] as const,
    list: (status: string | undefined) =>
      [...queryKeys.implHandoffs.all, 'list', status ?? 'all'] as const,
    detail: (id: string) => [...queryKeys.implHandoffs.all, 'detail', id] as const,
  },
  aiActionPolicies: {
    all: ['aiActionPolicies'] as const,
    list: () => [...queryKeys.aiActionPolicies.all, 'list'] as const,
  },
  suggestionRules: {
    all: ['suggestionRules'] as const,
    list: () => [...queryKeys.suggestionRules.all, 'list'] as const,
  },
  learnedPreferences: {
    all: ['learnedPreferences'] as const,
    list: (actionKind: string | undefined) =>
      [...queryKeys.learnedPreferences.all, 'list', actionKind ?? 'all'] as const,
  },
  webhookDeliveries: {
    all: ['webhookDeliveries'] as const,
    list: (filter: Record<string, unknown>) =>
      [...queryKeys.webhookDeliveries.all, 'list', filter] as const,
  },
  watchdogAlerts: {
    all: ['watchdogAlerts'] as const,
    search: (query: Record<string, unknown>) =>
      [...queryKeys.watchdogAlerts.all, 'search', query] as const,
    openCount: () => [...queryKeys.watchdogAlerts.all, 'openCount'] as const,
    onCall: () => [...queryKeys.watchdogAlerts.all, 'onCall'] as const,
    detail: (id: string) => [...queryKeys.watchdogAlerts.all, 'detail', id] as const,
  },
  watchdogOperations: {
    all: ['watchdogOperations'] as const,
    status: () => [...queryKeys.watchdogOperations.all, 'status'] as const,
    posture: (month: string | null) =>
      [...queryKeys.watchdogOperations.all, 'posture', month ?? 'current'] as const,
  },
  watchdogTriage: {
    all: ['watchdogTriage'] as const,
    alert: (id: string) => [...queryKeys.watchdogTriage.all, id] as const,
  },
  watchdogBlocks: {
    all: ['watchdogBlocks'] as const,
    overview: () => [...queryKeys.watchdogBlocks.all, 'overview'] as const,
    list: () => [...queryKeys.watchdogBlocks.all, 'list'] as const,
  },
  watchdogRowFlagging: {
    all: ['watchdogRowFlagging'] as const,
  },
  watchdogAi: {
    all: ['watchdogAi'] as const,
    overview: () => [...queryKeys.watchdogAi.all, 'overview'] as const,
    alert: (id: string) => [...queryKeys.watchdogAi.all, 'alert', id] as const,
  },
  watchdogSuppressions: {
    all: ['watchdogSuppressions'] as const,
    list: () => [...queryKeys.watchdogSuppressions.all, 'list'] as const,
    falsePositives: () => [...queryKeys.watchdogSuppressions.all, 'falsePositives'] as const,
  },
  watchdogAddresses: {
    all: ['watchdogAddresses'] as const,
    detail: (address: string) => [...queryKeys.watchdogAddresses.all, address] as const,
    timeline: (address: string) =>
      [...queryKeys.watchdogAddresses.all, address, 'timeline'] as const,
  },
  watchdogHeartbeats: {
    all: ['watchdogHeartbeats'] as const,
    list: () => [...queryKeys.watchdogHeartbeats.all, 'list'] as const,
  },
  watchdogEvents: {
    all: ['watchdogEvents'] as const,
    list: (query: Record<string, unknown>) =>
      [...queryKeys.watchdogEvents.all, 'list', query] as const,
    verdictCounts: () => [...queryKeys.watchdogEvents.all, 'verdictCounts'] as const,
  },
  watchdogHeartbeatHistory: {
    all: ['watchdogHeartbeatHistory'] as const,
    list: (query: Record<string, unknown>) =>
      [...queryKeys.watchdogHeartbeatHistory.all, 'list', query] as const,
  },
  watchdogSignals: {
    all: ['watchdogSignals'] as const,
    window: (window: string) => [...queryKeys.watchdogSignals.all, window] as const,
  },
  watchdogDashboard: {
    all: ['watchdogDashboard'] as const,
    window: (window: string) => [...queryKeys.watchdogDashboard.all, window] as const,
  },
  watchdogInsights: {
    all: ['watchdogInsights'] as const,
    window: (window: string) => [...queryKeys.watchdogInsights.all, window] as const,
  },
  watchdogActions: {
    all: ['watchdogActions'] as const,
    search: (query: Record<string, unknown>) =>
      [...queryKeys.watchdogActions.all, 'search', query] as const,
  },
  routerModels: {
    all: ['routerModels'] as const,
    list: (filter: Record<string, unknown>) =>
      [...queryKeys.routerModels.all, 'list', filter] as const,
    detail: (id: string) => [...queryKeys.routerModels.all, 'detail', id] as const,
    overrides: (id: string) => [...queryKeys.routerModels.all, 'overrides', id] as const,
  },
  workspaceObjects: {
    all: ['workspaceObjects'] as const,
    lists: () => [...queryKeys.workspaceObjects.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.workspaceObjects.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.workspaceObjects.all, 'detail', id] as const,
  },
  workspaceSearch: {
    all: ['workspaceSearch'] as const,
    results: (query: string) => [...queryKeys.workspaceSearch.all, 'results', query] as const,
  },
  workspaceActions: {
    all: ['workspaceActions'] as const,
    lists: () => [...queryKeys.workspaceActions.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.workspaceActions.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.workspaceActions.all, 'detail', id] as const,
  },
  agentSessions: {
    all: ['agentSessions'] as const,
    lists: () => [...queryKeys.agentSessions.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.agentSessions.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.agentSessions.all, 'detail', id] as const,
  },
  agentCommands: {
    all: ['agentCommands'] as const,
    lists: () => [...queryKeys.agentCommands.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.agentCommands.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.agentCommands.all, 'detail', id] as const,
  },
  agentRepos: {
    all: ['agentRepos'] as const,
    lists: () => [...queryKeys.agentRepos.all, 'list'] as const,
    list: (filters: Record<string, unknown>) => [...queryKeys.agentRepos.lists(), filters] as const,
  },
  agentEvents: {
    all: ['agentEvents'] as const,
    lists: () => [...queryKeys.agentEvents.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.agentEvents.lists(), filters] as const,
  },
  agentCapabilities: {
    all: ['agentCapabilities'] as const,
    lists: () => [...queryKeys.agentCapabilities.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.agentCapabilities.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.agentCapabilities.all, 'detail', id] as const,
  },
  agentRecipes: {
    all: ['agentRecipes'] as const,
    lists: () => [...queryKeys.agentRecipes.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.agentRecipes.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.agentRecipes.all, 'detail', id] as const,
    runs: (recipeId: string) => [...queryKeys.agentRecipes.all, 'runs', recipeId] as const,
  },
  agentRecipeRuns: {
    all: ['agentRecipeRuns'] as const,
    detail: (id: string) => [...queryKeys.agentRecipeRuns.all, 'detail', id] as const,
  },
  agentMarketplace: {
    all: ['agentMarketplace'] as const,
    lists: () => [...queryKeys.agentMarketplace.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.agentMarketplace.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.agentMarketplace.all, 'detail', id] as const,
  },
  agentActivityMemory: {
    all: ['agentActivityMemory'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.agentActivityMemory.all, 'list', filters] as const,
  },
  agentOrganizations: {
    all: ['agentOrganizations'] as const,
    lists: () => [...queryKeys.agentOrganizations.all, 'list'] as const,
    members: (orgId: string) => [...queryKeys.agentOrganizations.all, 'members', orgId] as const,
  },
  devices: {
    all: ['devices'] as const,
    lists: () => [...queryKeys.devices.all, 'list'] as const,
    list: (filters: Record<string, unknown>) => [...queryKeys.devices.lists(), filters] as const,
    detail: (id: string) => [...queryKeys.devices.all, 'detail', id] as const,
  },
  researchProviders: {
    all: ['researchProviders'] as const,
    list: () => ['researchProviders', 'list'] as const,
    choices: () => ['researchProviders', 'choices'] as const,
    templates: () => ['researchProviders', 'templates'] as const,
    usage: (id: string) => ['researchProviders', 'usage', id] as const,
    detail: (id: string) => ['researchProviders', 'detail', id] as const,
  },
  researchProviderKinds: {
    all: ['researchProviderKinds'] as const,
    list: () => ['researchProviderKinds', 'list'] as const,
    details: () => ['researchProviderKinds', 'details'] as const,
  },
  researchFetchStrategies: {
    all: ['researchFetchStrategies'] as const,
  },
  researchPlatforms: {
    all: ['researchPlatforms'] as const,
    list: () => ['researchPlatforms', 'list'] as const,
  },
  deepResearch: {
    all: ['deepResearch'] as const,
    eligibility: () => ['deepResearch', 'eligibility'] as const,
    jobs: () => ['deepResearch', 'jobs'] as const,
    jobsPage: (query: object) => ['deepResearch', 'jobs', 'page', query] as const,
    job: (id: string) => ['deepResearch', 'job', id] as const,
    share: (id: string) => ['deepResearch', 'share', id] as const,
    shared: (token: string) => ['deepResearch', 'shared', token] as const,
    sharedTranslation: (token: string, revision: number, locale: string) =>
      ['deepResearch', 'shared', token, 'translation', revision, locale] as const,
    admin: () => ['deepResearch', 'admin'] as const,
    quote: () => ['deepResearch', 'quote'] as const,
    report: (id: string) => ['deepResearch', 'report', id] as const,
    reportVersion: (id: string, revision: number) =>
      ['deepResearch', 'report', id, 'version', revision] as const,
    reportTranslation: (id: string, revision: number, locale: string) =>
      ['deepResearch', 'report', id, 'translation', revision, locale] as const,
  },
  deepResearchDashboard: {
    all: ['deepResearchDashboard'] as const,
    overview: (days: number) => ['deepResearchDashboard', 'overview', days] as const,
    jobs: (query: object) => ['deepResearchDashboard', 'jobs', query] as const,
  },
  researchGovernance: {
    all: ['researchGovernance'] as const,
    settings: () => ['researchGovernance', 'settings'] as const,
    costs: (query: { days: number; groupBy: string }) =>
      ['researchGovernance', 'costs', query] as const,
    health: () => ['researchGovernance', 'health'] as const,
  },
  researchRuns: {
    all: ['researchRuns'] as const,
    list: (limit: number) => ['researchRuns', 'list', limit] as const,
    detail: (id: string) => ['researchRuns', 'detail', id] as const,
  },
  localFrontier: {
    catalog: (filters: Record<string, unknown>) => ['local-frontier', 'catalog', filters] as const,
    catalogEntry: (id: string) => ['local-frontier', 'catalog', id] as const,
    pullJobs: () => ['local-frontier', 'pull-jobs'] as const,
    pullJob: (id: string) => ['local-frontier', 'pull-job', id] as const,
    hardware: () => ['local-frontier', 'hardware'] as const,
    loadedModel: () => ['local-frontier', 'loaded-model'] as const,
    runtimeInfo: () => ['local-frontier', 'runtime-info'] as const,
    hfSearch: (query: Record<string, unknown>) => ['local-frontier', 'hf-search', query] as const,
    hfDetails: (repo: string) => ['local-frontier', 'hf-details', repo] as const,
  },
  emailSignatures: {
    all: ['emailSignatures'] as const,
    list: () => ['emailSignatures', 'list'] as const,
  },
  emailTemplates: {
    all: ['emailTemplates'] as const,
    list: () => ['emailTemplates', 'list'] as const,
  },
  connectorGrants: {
    all: ['connectorGrants'] as const,
    list: (connectorId: string) => ['connectorGrants', 'list', connectorId] as const,
    sharedWithMe: ['connectorGrants', 'sharedWithMe'] as const,
  },
  chatShares: {
    all: ['chatShares'] as const,
    detail: (threadId: string) => ['chatShares', 'detail', threadId] as const,
  },
  promptTemplates: {
    all: ['promptTemplates'] as const,
    list: (filters: { q: string; tag: string | null; favoriteOnly: boolean }) =>
      ['promptTemplates', 'list', filters] as const,
  },
  plugins: {
    all: ['plugins'] as const,
    catalog: (filters: { q: string; category: string }, locale: string) =>
      ['plugins', 'catalog', filters, locale] as const,
    detail: (slug: string, locale: string) => ['plugins', 'detail', slug, locale] as const,
    catalogRoot: () => ['plugins', 'catalog'] as const,
    detailRoot: () => ['plugins', 'detail'] as const,
    installsRoot: () => ['plugins', 'installs'] as const,
    installs: (locale: string) => ['plugins', 'installs', locale] as const,
    serversRoot: () => ['plugins', 'servers'] as const,
    servers: () => ['plugins', 'servers', 'list'] as const,
    mentionsRoot: () => ['plugins', 'mentions'] as const,
    mentions: (locale: string) => ['plugins', 'mentions', locale] as const,
    consentPending: (conversationId: string) =>
      ['plugins', 'consent', 'pending', conversationId] as const,
    consentPendingRoot: () => ['plugins', 'consent', 'pending'] as const,
    chatGrants: () => ['plugins', 'consent', 'chat-grants'] as const,
    connectPending: (conversationId: string | null) =>
      ['plugins', 'connect', 'pending', conversationId ?? 'all'] as const,
    connectPendingRoot: () => ['plugins', 'connect', 'pending'] as const,
    connectTiming: () => ['plugins', 'connect', 'timing'] as const,
    connections: () => ['plugins', 'connections'] as const,
    adminOAuthApps: () => ['plugins', 'admin', 'oauth-apps'] as const,
    adminCatalog: () => ['plugins', 'admin', 'catalog'] as const,
    adminSettings: () => ['plugins', 'admin', 'settings'] as const,
  },
  runtimeProgress: {
    all: ['runtimeProgress'] as const,
    probes: () => [...queryKeys.runtimeProgress.all, 'probe'] as const,
    ollamaProbe: () => [...queryKeys.runtimeProgress.probes(), 'ollama'] as const,
    llamacppProbe: () => [...queryKeys.runtimeProgress.probes(), 'llamacpp'] as const,
  },
  gatewayConfig: {
    all: ['gatewayConfig'] as const,
    list: () => ['gatewayConfig', 'list'] as const,
  },
  // Model prices. A namespace of its own rather than a branch of
  // smartRouterAdmin: the chain and the rate card are owned by different
  // controllers, and publishing a price must not invalidate the router
  // revision list.
  adminModelCosts: {
    all: ['adminModelCosts'] as const,
    catalog: () => [...queryKeys.adminModelCosts.all, 'catalog'] as const,
    unpriced: (page: number, pageSize: number, search: string) =>
      [...queryKeys.adminModelCosts.all, 'unpriced', { page, pageSize, search }] as const,
  },
  // Live Intelligence (ADR-221). The SSE feed is not cached here; only the REST reads are.
  speechCosts: {
    report: (days: number) => ['speech-costs', days] as const,
  },
  live: {
    all: ['live'] as const,
    config: () => [...queryKeys.live.all, 'config'] as const,
    usage: () => [...queryKeys.live.all, 'usage'] as const,
    history: () => [...queryKeys.live.all, 'history'] as const,
    historyEvents: (sessionId: string) =>
      [...queryKeys.live.all, 'history-events', sessionId] as const,
    eventVersions: (eventId: string) => [...queryKeys.live.all, 'event-versions', eventId] as const,
    adminOverview: (days: number) => [...queryKeys.live.all, 'admin-overview', days] as const,
    adminPolicy: () => [...queryKeys.live.all, 'admin-policy'] as const,
    adminUserUsage: (userId: string) =>
      [...queryKeys.live.all, 'admin-user-usage', userId] as const,
  },
  // Highlight Studio. The job stream writes straight into `job(id)`.
  highlights: {
    all: ['highlights'] as const,
    config: () => [...queryKeys.highlights.all, 'config'] as const,
    plans: () => [...queryKeys.highlights.all, 'plans'] as const,
    jobs: () => [...queryKeys.highlights.all, 'jobs'] as const,
    previousJobsRoot: () => [...queryKeys.highlights.all, 'previous-jobs'] as const,
    // Separate from `jobs()` (the Active tab's infinite list) so switching tabs never mixes caches.
    previousJobs: (pageSize: number, cursor: string | null, search: string) =>
      [...queryKeys.highlights.all, 'previous-jobs', pageSize, cursor, search] as const,
    job: (jobId: string) => [...queryKeys.highlights.all, 'job', jobId] as const,
    clips: (jobId: string) => [...queryKeys.highlights.all, 'clips', jobId] as const,
    // The job's status is part of the key, so a finished job asks again; a pick drops every one.
    maybesRoot: (jobId: string) => [...queryKeys.highlights.all, 'maybes', jobId] as const,
    maybes: (jobId: string, status: string) =>
      [...queryKeys.highlights.all, 'maybes', jobId, status] as const,
    estimate: (request: string) => [...queryKeys.highlights.all, 'estimate', request] as const,
    retryDraft: (jobId: string) => [...queryKeys.highlights.all, 'retry-draft', jobId] as const,
    modelEligibility: (catalogue: string) =>
      [...queryKeys.highlights.all, 'model-eligibility', catalogue] as const,
    // The rendition id too: a new cut of the same shape is another file.
    media: (clipId: string, kind: string, aspect: string, renditionId: string) =>
      [...queryKeys.highlights.all, 'media', clipId, kind, aspect, renditionId] as const,
    youtubeAccounts: () => [...queryKeys.highlights.all, 'youtube-accounts'] as const,
    youtubeVideosRoot: () => [...queryKeys.highlights.all, 'youtube-videos'] as const,
    youtubeVideos: (accountId: string, filter: string) =>
      [...queryKeys.highlights.youtubeVideosRoot(), accountId, filter] as const,
    oauthCallback: (state: string) =>
      [...queryKeys.highlights.all, 'oauth-callback', state] as const,
    adminOverview: () => [...queryKeys.highlights.all, 'admin-overview'] as const,
    adminJobs: (pageSize: number, cursor: string | null) =>
      [...queryKeys.highlights.all, 'admin-jobs', pageSize, cursor] as const,
    adminPolicy: () => [...queryKeys.highlights.all, 'admin-policy'] as const,
    adminYoutubeApp: () => [...queryKeys.highlights.all, 'admin-youtube-app'] as const,
    adminTiktokApp: () => [...queryKeys.highlights.all, 'admin-tiktok-app'] as const,
    tiktokAccounts: () => [...queryKeys.highlights.all, 'tiktok-accounts'] as const,
    // Asked of TikTok again every time the post form opens (TikTok's content sharing rules).
    tiktokCreator: (accountId: string) =>
      [...queryKeys.highlights.all, 'tiktok-creator', accountId] as const,
    tiktokPostsRoot: () => [...queryKeys.highlights.all, 'tiktok-posts'] as const,
    /** `jobId` '' is every post of the caller. */
    tiktokPosts: (jobId: string) => [...queryKeys.highlights.tiktokPostsRoot(), jobId] as const,
    tiktokOauthCallback: (state: string) =>
      [...queryKeys.highlights.all, 'tiktok-oauth-callback', state] as const,
    adminSourceFetch: () => [...queryKeys.highlights.all, 'admin-source-fetch'] as const,
    adminUserUsage: (userId: string) =>
      [...queryKeys.highlights.all, 'admin-user-usage', userId] as const,
  },
  smartRouterAdmin: {
    all: ['smartRouterAdmin'] as const,
    lists: () => [...queryKeys.smartRouterAdmin.all, 'list'] as const,
    list: (filters: Record<string, unknown>) =>
      [...queryKeys.smartRouterAdmin.lists(), filters] as const,
    detail: (id: string | null) => [...queryKeys.smartRouterAdmin.all, 'detail', id] as const,
    // The model catalog an entry may name. Separate from the revision keys on
    // purpose: publishing a revision does not change which models exist.
    selectableDeployments: () =>
      [...queryKeys.smartRouterAdmin.all, 'selectableDeployments'] as const,
    // Assistant models are a different surface from the chain: changing the
    // research gate's model must not invalidate the revision list.
    assistantModels: (role: string) =>
      [...queryKeys.smartRouterAdmin.all, 'assistantModels', role] as const,
  },
} as const;
