import { ClawEffortProfile } from '@claw/shared-types';
import { EFFORT_NATIVE_VALUE } from '@claw/shared-utilities';

import { OLLAMA_PROVIDER } from '../../../common/constants/execution.constants';
import { LONG_INPUT_READ_WORKFLOW } from './long-input.constants';
import {
  PAYG_WORKFLOW_COST_ENSEMBLE_CLASSIFY,
  PAYG_WORKFLOW_OFFICE_EDIT_PLAN,
  PAYG_WORKFLOW_PLATFORM_SUMMARY,
  PAYG_WORKFLOW_VISION_HELPER,
  PAYG_WORKFLOW_VISION_PROMPT,
} from './payg.constants';

/**
 * The page or the coding agent names the level the user picked on this header; absent means none was picked, and
 * `chat.lowestEffortByDefault` then decides.
 */
export const CLAW_EFFORT_HEADER = 'x-claw-effort';

/**
 * The levels a person can pick, lowest first. MINIMAL is "Instant" (thinking off), and what a call without a pick gets.
 */
// invariant(protocol): the effort contract shared with the web app and the coding agent.
export const PICKABLE_EFFORTS: readonly ClawEffortProfile[] = [
  ClawEffortProfile.MINIMAL,
  ClawEffortProfile.LOW,
  ClawEffortProfile.MEDIUM,
  ClawEffortProfile.HIGH,
  ClawEffortProfile.XHIGH,
  ClawEffortProfile.MAX,
];

/** The word each level is on the wire; a level missing here has no native value. */
export const EFFORT_NATIVE_VALUE_BY_PROFILE: ReadonlyMap<string, string> = new Map(
  Object.entries(EFFORT_NATIVE_VALUE),
);

/** How some catalogs spell "thinking off"; sent for Instant when the model declares it and no `minimal`. */
export const EFFORT_OFF_VALUE = 'none';

/** The lanes whose `think` is already off unless a level is sent, so Instant needs no value there. */
export const OLLAMA_EFFORT_PROVIDERS: readonly string[] = ['OLLAMA', OLLAMA_PROVIDER];

/** What a call nobody picked a level for asks for: shown as "Instant (default)" in the web app and the agent. */
// invariant(protocol): must match the level those clients tick before a pick.
export const DEFAULT_TURN_EFFORT = ClawEffortProfile.MINIMAL;

/** Prefix under which a refused default level is remembered for a model. */
export const EFFORT_PARAMETER_PREFIX = 'effort:';

/** Helper calls that read, describe, sort or plan from input; they never take the picked level. */
export const FIXED_LOW_EFFORT_WORKFLOWS: readonly string[] = [
  LONG_INPUT_READ_WORKFLOW,
  PAYG_WORKFLOW_VISION_PROMPT,
  PAYG_WORKFLOW_VISION_HELPER,
  PAYG_WORKFLOW_COST_ENSEMBLE_CLASSIFY,
  PAYG_WORKFLOW_OFFICE_EDIT_PLAN,
  PAYG_WORKFLOW_PLATFORM_SUMMARY,
];

export const EFFORT_REJECTION_STATUSES: readonly number[] = [400, 422];

export const EFFORT_REJECTION_PATTERN = /reasoning|effort|thinking|output_config|\bthink\b/iu;

/**
 * The only thing looked for in a refusal's raw body, which can echo the request: the name of the field itself, not a
 * word a prompt is likely to contain.
 */
export const EFFORT_FIELD_PATTERN =
  /reasoning[_.]effort|output_config|thinking[_ ]?(?:level|budget|config)/iu;

/** How a validator that names the refused word, and not the field, introduces it. */
// invariant(protocol): error wordings of provider request validators.
export const EFFORT_REFUSED_VALUE_PREFIXES: readonly string[] = [
  'unknown variant ',
  'unsupported value: ',
  'invalid value: ',
  'does not support ',
];

/** The quote marks such a message puts round the word. */
export const EFFORT_VALUE_QUOTES: readonly string[] = ['`', "'", '"'];
