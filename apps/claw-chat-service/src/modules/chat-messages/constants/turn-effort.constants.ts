import { ClawEffortProfile } from '@claw/shared-types';
import { EFFORT_NATIVE_VALUE } from '@claw/shared-utilities';

import { OLLAMA_PROVIDER } from '../../../common/constants/execution.constants';
import { LONG_INPUT_READ_WORKFLOW } from './long-input.constants';
import {
  PAYG_WORKFLOW_COST_ENSEMBLE_CLASSIFY,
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

/** Helper calls that read, describe or sort input; they never take the picked level. */
export const FIXED_LOW_EFFORT_WORKFLOWS: readonly string[] = [
  LONG_INPUT_READ_WORKFLOW,
  PAYG_WORKFLOW_VISION_PROMPT,
  PAYG_WORKFLOW_VISION_HELPER,
  PAYG_WORKFLOW_COST_ENSEMBLE_CLASSIFY,
];

export const EFFORT_REJECTION_STATUSES: readonly number[] = [400, 422];

export const EFFORT_REJECTION_PATTERN = /reasoning|effort|thinking|output_config|\bthink\b/iu;
