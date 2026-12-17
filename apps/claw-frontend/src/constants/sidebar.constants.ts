import { ProductFeature } from '@claw/shared-types';
import {
  LayoutDashboard,
  LayoutGrid,
  MessageSquare,
  GitCompareArrows,
  Layers,
  GitFork,
  Wrench,
  Trophy,
  ShieldCheck,
  ShieldAlert,
  Coins,
  Users,
  Plug,
  Puzzle,
  Cpu,
  Store,
  Route,
  Router,
  FlaskConical,
  Brain,
  BookOpen,
  FolderOpen,
  Shield,
  ScrollText,
  Activity,
  Settings,
  Workflow,
  CheckSquare,
  AudioLines,
  Clapperboard,
  Terminal,
  GitBranch,
  Bot,
  Radar,
  Radio,
  Receipt,
  KeyRound,
  Globe,
  Search,
  Mail,
  ListTodo,
  Hash,
  FileText,
  Frame as Figma,
  Inbox,
  Sparkles,
  Newspaper,
  SlidersHorizontal,
  Send,
  ScrollIcon,
  CreditCard,
  Wallet,
  Gauge,
  UserCog,
  LockKeyhole,
  Rocket,
  Code2,
  Zap,
  Siren,
  Telescope,
} from 'lucide-react';

import { OptionalService } from '@/enums/optional-service.enum';

import { CODING_AGENT_PATH } from './coding-agent.constants';
import { REGISTRY_SETTINGS_DEFAULT_SCOPE } from './registry-settings.constants';
import { ROUTES } from './routes.constants';

export type SidebarItem = {
  labelKey: string;
  href: string;
  icon: typeof MessageSquare;
  badge?: string;
  children?: SidebarItem[];
  requiredService?: OptionalService;
  disabled?: boolean;
  superAdminOnly?: boolean;
  /** Deep research: listed only while it is on for this user (their role, the switch and their plan). */
  deepResearch?: boolean;
  /** A product feature: listed only while the access hook lists it (ADR-242). */
  feature?: ProductFeature;
  /** Set by the visibility filter: the plan offers this feature with an upgrade. */
  isLocked?: boolean;
  /** A group that stays while any child is visible, even without access to its own page. */
  showWhenAnyChildVisible?: boolean;
};

export const SIDEBAR_NAV_ITEMS: SidebarItem[] = [
  { labelKey: 'nav.dashboard', href: ROUTES.DASHBOARD, icon: LayoutDashboard },
  { labelKey: 'nav.threads', href: ROUTES.THREAD_PUBLICATIONS, icon: Newspaper },
  { labelKey: 'chat.threadBoardNavLabel', href: ROUTES.THREAD_BOARD, icon: LayoutGrid },
  {
    labelKey: 'live.nav.live',
    href: ROUTES.LIVE,
    icon: Radio,
    feature: ProductFeature.LIVE_VIDEOS,
  },
  {
    labelKey: 'highlights.nav.highlights',
    href: ROUTES.HIGHLIGHTS,
    icon: Clapperboard,
    feature: ProductFeature.HIGHLIGHTS,
  },
  {
    labelKey: 'deepResearchJobs.nav',
    href: ROUTES.DEEP_RESEARCH,
    icon: Telescope,
    deepResearch: true,
  },
  {
    labelKey: 'nav.chat',
    href: ROUTES.CHAT,
    icon: MessageSquare,
    children: [
      { labelKey: 'nav.compareModels', href: ROUTES.CHAT_COMPARE, icon: GitCompareArrows },
      { labelKey: 'nav.consensusMode', href: ROUTES.CHAT_CONSENSUS, icon: Layers },
      { labelKey: 'nav.escalationChain', href: ROUTES.CHAT_ESCALATION, icon: GitFork },
      { labelKey: 'nav.repairLab', href: ROUTES.CHAT_REPAIR, icon: Wrench },
      { labelKey: 'nav.decomposeLab', href: ROUTES.CHAT_DECOMPOSE, icon: Layers },
      { labelKey: 'nav.bestOfNLab', href: ROUTES.CHAT_BEST_OF_N, icon: Trophy },
      { labelKey: 'nav.verifierLab', href: ROUTES.CHAT_VERIFY, icon: ShieldCheck },
      { labelKey: 'nav.pipelineLab', href: ROUTES.CHAT_PIPELINE, icon: Layers },
      { labelKey: 'nav.costEnsemble', href: ROUTES.CHAT_COST_ENSEMBLE, icon: Coins },
      { labelKey: 'nav.rolePackLab', href: ROUTES.CHAT_ROLE_PACK, icon: Users },
    ],
  },
  { labelKey: 'nav.connectors', href: ROUTES.CONNECTORS, icon: Plug },
  {
    labelKey: 'nav.research',
    href: ROUTES.RESEARCH_RUNS,
    icon: Search,
    children: [
      { labelKey: 'nav.researchProviders', href: ROUTES.RESEARCH_PROVIDERS, icon: Globe },
      { labelKey: 'nav.researchPlatforms', href: ROUTES.RESEARCH_PLATFORMS, icon: LayoutGrid },
      { labelKey: 'nav.researchGovernance', href: ROUTES.RESEARCH_GOVERNANCE, icon: Coins },
      { labelKey: 'nav.researchRuns', href: ROUTES.RESEARCH_RUNS, icon: Search },
      {
        labelKey: 'deepResearchDashboard.nav',
        href: ROUTES.RESEARCH_DEEP_DASHBOARD,
        icon: LayoutGrid,
      },
      {
        labelKey: 'deepResearchHub.nav',
        href: ROUTES.RESEARCH_DEEP_SETTINGS,
        icon: SlidersHorizontal,
      },
    ],
  },
  {
    labelKey: 'nav.workspace',
    href: ROUTES.WORKSPACE,
    icon: Workflow,
    children: [
      { labelKey: 'nav.workspaceAppConfigs', href: ROUTES.WORKSPACE_APP_CONFIGS, icon: KeyRound },
      { labelKey: 'nav.workspaceAutomations', href: ROUTES.WORKSPACE_AUTOMATIONS, icon: Zap },
      { labelKey: 'nav.workspaceInbox', href: ROUTES.WORKSPACE_INBOX, icon: Inbox },
      {
        labelKey: 'nav.workspaceSemanticSearch',
        href: ROUTES.WORKSPACE_SEMANTIC_SEARCH,
        icon: Sparkles,
      },
      { labelKey: 'nav.workspaceDigest', href: ROUTES.WORKSPACE_DIGEST, icon: Newspaper },
      { labelKey: 'nav.workspaceActions', href: ROUTES.WORKSPACE_ACTIONS, icon: CheckSquare },
      { labelKey: 'nav.workspaceApprovals', href: ROUTES.WORKSPACE_APPROVALS, icon: CheckSquare },
      {
        labelKey: 'nav.workspaceAutomationPreferences',
        href: ROUTES.WORKSPACE_AUTOMATION_PREFERENCES,
        icon: SlidersHorizontal,
      },
      {
        labelKey: 'nav.workspaceEmailSignatures',
        href: ROUTES.WORKSPACE_EMAIL_SIGNATURES,
        icon: Mail,
      },
      {
        labelKey: 'nav.workspaceEmailTemplates',
        href: ROUTES.WORKSPACE_EMAIL_TEMPLATES,
        icon: Mail,
      },
      {
        labelKey: 'nav.workspaceImplHandoffs',
        href: ROUTES.WORKSPACE_IMPL_HANDOFFS,
        icon: Send,
      },
      { labelKey: 'nav.workspaceSyncHealth', href: ROUTES.WORKSPACE_SYNC_HEALTH, icon: Activity },
      { labelKey: 'nav.workspaceGmail', href: ROUTES.WORKSPACE_GMAIL, icon: Mail },
      { labelKey: 'nav.workspaceJira', href: ROUTES.WORKSPACE_JIRA, icon: ListTodo },
      {
        labelKey: 'nav.workspaceSourceControl',
        href: ROUTES.WORKSPACE_SOURCE_CONTROL,
        icon: GitBranch,
      },
      { labelKey: 'nav.workspaceSlack', href: ROUTES.WORKSPACE_SLACK, icon: Hash },
      { labelKey: 'nav.workspaceDocs', href: ROUTES.WORKSPACE_DOCS, icon: FileText },
      { labelKey: 'nav.workspaceConfluence', href: ROUTES.WORKSPACE_CONFLUENCE, icon: BookOpen },
      { labelKey: 'nav.workspaceFigma', href: ROUTES.WORKSPACE_FIGMA, icon: Figma },
      { labelKey: 'nav.workspaceWorkflows', href: ROUTES.WORKSPACE_WORKFLOWS, icon: Workflow },
    ],
  },
  {
    labelKey: 'nav.agent',
    href: ROUTES.AGENT,
    icon: Bot,
    children: [
      { labelKey: 'nav.agentTerminal', href: ROUTES.AGENT_TERMINAL, icon: Terminal },
      { labelKey: 'nav.agentCapabilities', href: ROUTES.AGENT_CAPABILITIES, icon: Shield },
      { labelKey: 'nav.agentRecipes', href: ROUTES.AGENT_RECIPES, icon: ListTodo },
      { labelKey: 'nav.agentMarketplace', href: ROUTES.AGENT_MARKETPLACE, icon: Store },
      { labelKey: 'nav.agentActivity', href: ROUTES.AGENT_ACTIVITY, icon: Activity },
      { labelKey: 'nav.agentActivityMemory', href: ROUTES.AGENT_ACTIVITY_MEMORY, icon: Brain },
      { labelKey: 'nav.agentRepos', href: ROUTES.AGENT_REPOS, icon: GitBranch },
    ],
  },
  {
    labelKey: 'nav.models',
    href: ROUTES.MODELS,
    icon: Cpu,
    requiredService: OptionalService.OLLAMA,
    children: [
      {
        labelKey: 'nav.modelCatalog',
        href: ROUTES.MODELS_CATALOG,
        icon: Store,
        requiredService: OptionalService.OLLAMA,
      },
      {
        labelKey: 'nav.discovery',
        href: ROUTES.MODELS_DISCOVERY,
        icon: Radar,
        requiredService: OptionalService.OLLAMA,
      },
      {
        labelKey: 'nav.modelLocalFrontier',
        href: ROUTES.MODELS_LOCAL_FRONTIER,
        icon: Cpu,
        requiredService: OptionalService.LLAMACPP,
      },
    ],
  },
  {
    labelKey: 'nav.routing',
    href: ROUTES.ROUTING,
    icon: Route,
    children: [
      { labelKey: 'nav.replayLab', href: ROUTES.ROUTING_REPLAY, icon: FlaskConical },
      { labelKey: 'nav.recoveryLab', href: ROUTES.ROUTING_RECOVERY, icon: Activity },
      { labelKey: 'nav.adaptiveInsights', href: ROUTES.ROUTING_ADAPTIVE_INSIGHTS, icon: Brain },
      { labelKey: 'nav.routingPlayground', href: ROUTES.ROUTING_PLAYGROUND, icon: FlaskConical },
    ],
  },
  { labelKey: 'nav.memory', href: ROUTES.MEMORY, icon: Brain },
  { labelKey: 'nav.context', href: ROUTES.CONTEXT, icon: BookOpen },
  { labelKey: 'nav.files', href: ROUTES.FILES, icon: FolderOpen },
  { labelKey: 'pluginsAccess.nav.plugins', href: ROUTES.PLUGINS, icon: Puzzle },
  { labelKey: 'nav.audits', href: ROUTES.AUDITS, icon: Shield },
  { labelKey: 'nav.logs', href: ROUTES.LOGS, icon: ScrollText },
  { labelKey: 'nav.observability', href: ROUTES.OBSERVABILITY, icon: Activity },
  {
    labelKey: 'nav.admin',
    href: ROUTES.ADMIN,
    icon: ShieldCheck,
    // An operator who holds one admin permission must still reach that page.
    showWhenAnyChildVisible: true,
    children: [
      { labelKey: 'nav.adminUsers', href: ROUTES.ADMIN_USERS, icon: Users },
      { labelKey: 'nav.adminFeedback', href: ROUTES.ADMIN_FEEDBACK, icon: MessageSquare },
      {
        labelKey: 'nav.adminAiActionPolicies',
        href: ROUTES.ADMIN_AI_ACTION_POLICIES,
        icon: ScrollIcon,
      },
      {
        labelKey: 'nav.adminSuggestionRules',
        href: ROUTES.ADMIN_SUGGESTION_RULES,
        icon: ScrollIcon,
      },
      {
        labelKey: 'nav.adminWebhookDeliveries',
        href: ROUTES.ADMIN_WEBHOOK_DELIVERIES,
        icon: ScrollIcon,
      },
      {
        labelKey: 'nav.adminPlans',
        href: ROUTES.ADMIN_PLANS,
        icon: CreditCard,
      },
      {
        labelKey: 'nav.adminRefunds',
        href: ROUTES.ADMIN_REFUNDS,
        icon: Receipt,
      },
      {
        labelKey: 'nav.billing',
        href: ROUTES.ADMIN_BILLING,
        icon: Gauge,
      },
      {
        labelKey: 'live.nav.adminLive',
        href: ROUTES.ADMIN_LIVE,
        icon: Radio,
      },
      {
        labelKey: 'highlights.nav.adminHighlights',
        href: ROUTES.ADMIN_HIGHLIGHTS,
        icon: Clapperboard,
      },
      {
        labelKey: 'speechCosts.nav.adminSpeechCosts',
        href: ROUTES.ADMIN_SPEECH_COSTS,
        icon: AudioLines,
      },
      {
        labelKey: 'nav.adminPaymentGateways',
        href: ROUTES.ADMIN_PAYMENT_GATEWAYS,
        icon: CreditCard,
      },
      {
        labelKey: 'nav.adminCredit',
        href: ROUTES.ADMIN_CREDIT,
        icon: Wallet,
      },
      {
        labelKey: 'nav.adminRoles',
        href: ROUTES.ADMIN_ROLES,
        icon: UserCog,
      },
      {
        labelKey: 'nav.adminRuntimeProgress',
        href: ROUTES.ADMIN_RUNTIME_PROGRESS,
        icon: Gauge,
      },
      {
        labelKey: 'nav.adminSettings',
        href: ROUTES.ADMIN_SETTINGS_SCOPE(REGISTRY_SETTINGS_DEFAULT_SCOPE),
        icon: SlidersHorizontal,
      },
      {
        labelKey: 'nav.adminDeployment',
        href: ROUTES.ADMIN_DEPLOYMENT,
        icon: Rocket,
        superAdminOnly: true,
      },
      {
        labelKey: 'nav.adminSecuritySessions',
        href: ROUTES.ADMIN_SECURITY_SESSIONS,
        icon: LockKeyhole,
        superAdminOnly: true,
      },
      {
        labelKey: 'nav.adminSecuritySignup',
        href: ROUTES.ADMIN_SECURITY_SIGNUP,
        icon: ShieldCheck,
      },
      {
        labelKey: 'nav.adminSecurityAbuse',
        href: ROUTES.ADMIN_SECURITY_ABUSE,
        icon: ShieldAlert,
      },
      {
        labelKey: 'nav.adminSecurityWatchdog',
        href: ROUTES.ADMIN_SECURITY_WATCHDOG,
        icon: Siren,
      },
      {
        labelKey: 'nav.adminSmartRouter',
        href: ROUTES.ADMIN_SMART_ROUTER,
        icon: Router,
      },
      {
        labelKey: 'nav.adminModelCosts',
        href: ROUTES.ADMIN_MODEL_COSTS,
        icon: Coins,
      },
      {
        labelKey: 'pluginsAccess.nav.adminPlugins',
        href: ROUTES.ADMIN_PLUGINS,
        icon: Puzzle,
      },
    ],
  },
  // The editor extension, for every signed-in user. It is a public marketing
  // route rather than a portal page, so it is the one nav item that leaves the
  // app — which is why it sits above the billing group rather than inside it.
  { labelKey: 'nav.codingAgent', href: CODING_AGENT_PATH, icon: Code2 },
  { labelKey: 'nav.plan', href: ROUTES.PLAN, icon: CreditCard },
  { labelKey: 'nav.billing', href: ROUTES.BILLING, icon: Receipt },
  { labelKey: 'nav.usage', href: ROUTES.USAGE, icon: Gauge },
  { labelKey: 'nav.settings', href: ROUTES.SETTINGS, icon: Settings },
];
