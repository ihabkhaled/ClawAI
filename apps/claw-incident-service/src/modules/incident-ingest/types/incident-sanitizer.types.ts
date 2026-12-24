import type { IncidentSanitizerFlag } from '../../incidents/enums/incident-sanitizer-flag.enum';
import type { IncidentQuarantineReason } from '../../incidents/enums/incident-stored.enum';

export type SecretRule = { pattern: RegExp; replacement: string };

/** One field on its way through the sanitizer. Each step rewrites `text` and adds what it noticed. */
export type SanitizerDraft = {
  text: string;
  flags: Set<IncidentSanitizerFlag>;
  reasons: Set<IncidentQuarantineReason>;
};

export type SanitizerFieldLimits = {
  maxLength: number;
  keptControls: ReadonlySet<string>;
};
