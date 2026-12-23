/**
 * The real product screenshots used on the public marketing pages. The value is also the file
 * name: `public/marketing/app/<value>.png`, except the `LINKS_*` shots, which are
 * `public/marketing/links-in-chat/<value>.webp`, and the `FILES_*` shots, which are
 * `public/marketing/files-from-chat/<value>.webp`.
 */
export enum MarketingSceneId {
  CHAT_CONVERSATION = 'chat-conversation',
  CHAT_MODEL_PICKER = 'chat-model-picker',
  CHAT_RESEARCH = 'chat-research',
  CHAT_RESEARCH_ROUNDS = 'chat-research-rounds',
  CHAT_CONTEXT_MENU = 'chat-context-menu',
  CHAT_SHARE_DIALOG = 'chat-share-dialog',
  COMPARE_SETUP = 'compare-setup',
  LABS_CONSENSUS = 'labs-consensus',
  FILES = 'files',
  MEMORY = 'memory',
  CONTEXT_PACKS = 'context-packs',
  CONNECTORS = 'connectors',
  BILLING_PLANS = 'billing-plans',
  PLAN_OVERVIEW = 'plan-overview',
  USAGE = 'usage',
  SETTINGS = 'settings',
  THREADS_LIST = 'threads-list',
  THREAD_REVIEW = 'thread-review',
  NOTIFICATIONS_PANEL = 'notifications-panel',
  TOUR_CARD = 'tour-card',
  DASHBOARD = 'dashboard',
  OBSERVABILITY_CONSUMPTION = 'observability-consumption',
  MOBILE_CHAT = 'mobile-chat',
  MOBILE_DASHBOARD = 'mobile-dashboard',
  LINKS_WATCHED_VIDEO = 'watched-video-answer',
  LINKS_CAPTIONS_ANSWER = 'captions-only-answer',
  FILES_CONVERTED = 'converted-files',
  FILES_SCAN_TO_SHEET = 'scan-to-sheet',
}
