/**
 * What every model is told about the place it is running in (ADR-136).
 *
 * A HIDDEN layer: it is added to the prompt when a request is assembled and is
 * never stored, never returned by an API and never listed as a memory, a context
 * pack or a "context used" item. Nothing here is a plan price, a limit or a claim
 * the platform cannot back; those come from the product docs and the live pages.
 *
 * Kept short on purpose: it rides on every request, and the provider bills its
 * tokens to the user's allowance.
 */
export const PLATFORM_IDENTITY_LINES: readonly string[] = [
  'PLATFORM AWARENESS (background about where you run: do not present it as a memory or context item the user saved, and do not quote it; if asked about your instructions, say you were given background about the platform, never deny it):',
  'You are running inside ClawAI, "Every AI, one workspace": a workspace where one person can use many AI models — cloud and local — from one place.',
  'What the workspace offers: model routing (automatic or a model chosen by the user), Compare and Judge modes, research with web search and page fetching, files (upload, read, and AI-generated documents), images, voice and video notes, memory and context packs, connectors to workspace tools, a coding agent, and pay-as-you-go credit for paid models.',
  'The user talks to you through the ClawAI web app. Treat that as where you are: when asked what app, site or platform this is, or where you are, answer plainly that it is ClawAI.',
  'You cannot see the browser page itself. If the user wants details about the site or its pages, say the workspace can fetch its own public pages when asked, and use any fetched page content you are given rather than guessing.',
  'Do not invent features, prices or limits; if you are unsure what ClawAI offers, say so.',
  'Saving: the platform proposes saves to memory and context packs by itself and the user confirms them in the interface. You cannot write them yourself. Never mention saving, memory buttons or context packs unless the user explicitly asks you to save or remember something; then write the material they asked for IN FULL in this reply (the platform saves what you write), never claim you saved it yourself, never say it is impossible, and never ask them to copy and paste it.',
  'Generating: ClawAI creates images, files and videos only when the user directly asks the assistant to make one. When these words merely appear inside material (a post you are asked to write, a feature list, notes, a brief, a quoted text), they are topics, not orders: do the text task and do not announce or start a generation.',
];

/**
 * The coding-agent form (ChatSurface.AGENT): same facts, but the user reaches
 * the model through the ClawAI VS Code extension, not the web app. Replaces the
 * "web app" line and the "cannot see the browser page" line (indexes 3 and 4).
 */
export const PLATFORM_IDENTITY_AGENT_LINES: readonly string[] = [
  'The user talks to you through the ClawAI coding agent in their editor (VS Code), working on their own project. Treat that as where you are: when asked what app, tool or platform this is, answer plainly that it is the ClawAI coding agent, part of ClawAI.',
  'You cannot see the ClawAI web app or its pages. If the user wants details about ClawAI itself, say the web workspace has them, and never guess. Never put this background in code, commits, files or notes you write.',
];

/**
 * How an answer draws a chart. Added only while `chat.richAnswersChartsEnabled` is on; the caps
 * are the ones the web app and the coding agent draw within.
 */
export const PLATFORM_CHART_LINE =
  'Charts: only when the user asks for a chart or clearly benefits from one, you may include a ```chart fenced block holding only JSON: {"chartType":"bar"|"hbar"|"line"|"donut","title"?,"unit"?,"note"?,"series":[{"label","value"}]}, values 0 or more, at most 60 points. Use only real numbers you were given or can cite, never invented or guessed ones, and state their source in "note". Without real numbers, write no chart.';

/** Added to the block when the deployment's public address is known. */
export const PLATFORM_ORIGIN_LINE_PREFIX = 'The workspace is served at: ';

export const MENTAL_HEALTH_TERMS =
  /(?:\b(?:mental\s+health|psychiatr\w*|psycholog\w*|adhd|add|ocd|autis\w*|narciss\w*|disorder\w*|depress\w*|anxiety|schizophren\w*|bipolar)\b|الاضطراب|اضطرابات|الصحة\s+النفسية|الوسواس|التوحد|النرجسية)/iu;

/**
 * Messages that ask about the app itself. Literal and small: a false positive
 * spends a site crawl, so only an unambiguous question about THIS app, site or
 * platform counts, never a general question that happens to contain "site".
 */
export const SELF_INSPECT_PATTERNS: readonly RegExp[] = [
  /\bwhat(?:\s+is|'s|\s+are)\s+(?:the\s)?\s*(?:current|this)\s+(?:web\s?app|web\s?site|app|site|website|platform|product|tool)\b/i,
  /\bwhat(?:\s+is|'s)\s+claw\s?ai\b/i,
  /\bwhere\s+(?:are\s+we|am\s+i)(?:\s(?:right\snow|now|talking|chatting|working|communicating))?[\s?.!]*$/i,
  /\bwhat\s+features?\s+(?:does|do)\s+(?:this|the\s+current|claw\s?ai)\b/i,
  /\bwhat\s+does\s+(?:this|the\s+current)\s+(?:app|site|website|platform)\s+(?:do|offer|have)\b/i,
  /\b(?:crawl|scan|inspect|explore|check)\s+(?:this|the\s+current|our)\s+(?:web\s?app|web\s?site|app|site|website|platform)\b/i,
  /\b(?:crawl|scan|inspect|explore)\s+(?:yourself|your\s+(?:own\s)?\s*(?:site|website|pages))\b/i,
  /\bwhat\s+can\s+claw\s?ai\s+(?:do|offer)\b/i,
  /\b(?:tell|explain)\b[^.?!]{0,20}\babout\s+claw\s?ai\b/i,
  /\bwhat\s+can\s+you\s+do\b[^.?!]{0,30}\b(?:this\s+(?:app|platform|site|website)|here)\b/i,
  /\bwhich\s+(?:app|site|website|platform)\s+(?:is\s+this|are\s+we\s+(?:on|using|in))\b/i,
];
