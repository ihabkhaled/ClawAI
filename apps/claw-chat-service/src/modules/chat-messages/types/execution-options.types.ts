import type { ClawEffortProfile, ClawSpeedProfile } from '@claw/shared-types';
import type { ToolChoiceMode } from '../../../common/enums';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import type { AnthropicVendorToolPolicy } from './anthropic-vendor-tools.types';
import type { CrawlRetrievalContext } from './crawl-retrieval.types';
import type { GeminiServerToolSelection } from './gemini.types';
import type { VendorServerTools } from './vendor-server-tools.types';
import type { VendorToolsPlan } from '../../vendor-tools/types/vendor-tool.types';
import type { FileContentCandidateOptions } from './file-writer.types';

export type ExecutionOptions = {
  fastPathEnabled: boolean;
  // Optional now: when undefined the adapter does NOT send max_tokens /
  // num_predict to the provider, letting the model decide its own stop
  // token. The cap is only applied when the thread explicitly sets one
  // (or the AUTO fast-path deliberately wants short replies).
  maxOutputTokens?: number;
  applyShortResponseConstraint: boolean;
  // Runtime V2 native tool calling. When set, the admitted tool catalog is
  // translated into the provider's native tool dialect and attached to the
  // request, and tool calls are parsed back off the response.
  //
  // This is the whole insertion point for native tools: ExecutionOptions is
  // already threaded callProvider -> dispatchProvider -> callCloudProvider ->
  // buildCloudProviderRequestBody, so no signature in that chain changes.
  //
  // Undefined means "no tools on this call" — ordinary chat, compare, judge
  // and every non-agent path are unaffected.
  toolCatalog?: readonly ToolDefinitionDto[];
  // The model catalog proves this exact model takes function tools, so they may go out natively even when its
  // provider is not in the dialect table (OpenRouter and the preset vendors). Undefined = the table alone decides.
  nativeToolsProven?: boolean;
  // The vendor refused our function tools for this model: write the catalog in the prompt instead. This is not
  // `vendorToolsOff`, which drops the vendor's OWN search and code tools.
  nativeToolsOff?: boolean;
  // How hard to push the model toward calling a tool this turn. Defaults to
  // AUTO when a catalog is present. REQUIRED must be released after one turn
  // or the run can never produce a final answer.
  toolChoice?: ToolChoiceMode;
  // Requested reasoning effort. Resolved per provider against the exact values
  // that model accepts — never mapped silently, so a request for MAX that the
  // model cannot honour is reported rather than quietly served as `low`.
  //
  // Undefined leaves every existing path exactly as it was: no effort
  // parameter is added to any request.
  effortProfile?: ClawEffortProfile;
  // Effort values this exact model is known to accept, from the capability
  // evidence registry. Empty or absent means nothing is proven, which resolves
  // to ClawAI-side orchestration rather than an invented provider value.
  effortSupportedValues?: readonly string[];
  // Set on the last retry after a provider refused the effort field: no field.
  effortOff?: boolean;
  // Set on the retry before it: the refused value; only a level under it is sent.
  effortBelow?: string;
  // Requested speed tier. Orthogonal to effort: high effort at standard speed
  // and medium effort on an accelerated tier are both valid combinations.
  speedProfile?: ClawSpeedProfile;
  // Tier values this exact model/account is known to accept. Empty means the
  // tier cannot be granted, which is reported rather than silently served as
  // standard-with-a-2x-label.
  speedSupportedValues?: readonly string[];
  // Pages from this turn's SITE_CRAWL run, if any. Presence (not the workflow
  // string, which this layer never re-checks) is what makes
  // `invokeProviderWithProgress` route an Ollama Cloud candidate through the
  // agentic retrieval loop instead of a single buffered/streamed call — see
  // ADR-093. Undefined on every other path: ordinary chat, compare, judge and
  // Runtime V2 are unaffected.
  crawlRetrieval?: CrawlRetrievalContext;
  // Who may write a FILE_GENERATION turn's content (F6, ADR-119): the model a
  // manual user picked goes first, and a local-only mode forbids hosted
  // writers. Undefined keeps the admin FILE_WRITER list, as AUTO always had.
  fileWriters?: FileContentCandidateOptions;
  // F093: send this call to Anthropic's native Messages API with prompt-cache
  // breakpoints. Set ONLY by the two chat chokepoints, after the per-model
  // catalog switch and the eligibility checks pass and BEFORE the PAYG hold is
  // taken (the hold is sized for the cache-write premium when this is true). A
  // caller must never set it itself. Undefined = no caching.
  anthropicPromptCache?: boolean;
  // Anthropic's own search, fetch and code tools for this turn, resolved from the registry settings by the chat
  // chokepoint. Honoured only on the cached native body. Never set on deep research. Undefined = no vendor tool.
  anthropicVendorTools?: AnthropicVendorToolPolicy;
  // OpenAI's and xAI's own search and code tools for this turn (sent to the Responses API). Same rules as above.
  vendorServerTools?: VendorServerTools;
  // Gemini's own search and code tools for this turn (sent on the native body). Same rules as above.
  geminiServerTools?: GeminiServerToolSelection;
  // Set by the normal chat's option builder: this call writes the answer, so the chokepoint may add vendor tools to it
  // (`VendorToolsManager`). Never set on a lab, judge, critic, helper, Deep research or the coding agent.
  vendorToolsOffer?: boolean;
  // Set once a vendor refused a tool: the retry carries none, so the answer is never lost to a tool.
  vendorToolsOff?: boolean;
  // Input tokens the credit hold adds for the results of the tool uses this turn may run.
  vendorToolsHoldTokens?: number;
  // The vendor's fees for those uses, held as money beside the tokens.
  vendorToolsHoldMicroUsd?: number;
  // What was allowed, so the reply reader and the sources step know the caps.
  vendorToolsPlan?: VendorToolsPlan;
};
