import { ClientSurface } from '@claw/shared-types';

import { OldEngineEvent } from '../../../common/enums/old-engine-event.enum';
import type { OldEngineMetric } from '../types/old-engine-use.types';

/** One counter per event: its Prometheus name and help text. */
export const OLD_ENGINE_METRICS: readonly OldEngineMetric[] = [
  {
    event: OldEngineEvent.TURN,
    name: 'claw_chat_old_engine_agent_turns_total',
    help: 'Coding-agent sends, regenerations and edits on the old chat engine.',
  },
  {
    event: OldEngineEvent.COMPARE,
    name: 'claw_chat_old_engine_agent_compare_total',
    help: 'Coding-agent comparisons (POST /chat-messages/parallel).',
  },
];

/** The apps that are the coding agent, whatever thread they write to. */
export const OLD_ENGINE_AGENT_SURFACES: readonly ClientSurface[] = [
  ClientSurface.VSCODE,
  ClientSurface.CLI,
];

/** No released client sends its version: this is what they are counted as. */
export const OLD_ENGINE_VERSION_UNREPORTED = 'unreported';
export const OLD_ENGINE_VERSION_OTHER = 'other';

export const OLD_ENGINE_VERSION_PATTERN = /^\d{1,3}\.\d{1,5}\.\d{1,5}$/u;

// invariant(security): the header is client written, so the number of series it can create is fixed.
export const OLD_ENGINE_MAX_VERSIONS = 40;
