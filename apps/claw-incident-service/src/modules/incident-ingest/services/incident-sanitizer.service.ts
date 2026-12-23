import { Injectable } from '@nestjs/common';

import {
  INCIDENT_LOG_TAIL_MAX_LENGTH,
  INCIDENT_MESSAGE_MAX_LENGTH,
} from '../../incidents/constants/incident-event-contract.constants';
import {
  IncidentQuarantineReason,
  IncidentTrustStatus,
} from '../../incidents/enums/incident-stored.enum';
import type {
  IncidentSanitizerInput,
  SanitizedIncidentText,
} from '../../incidents/types/incident-event.types';
import type { IncidentSanitizerPort } from '../../incidents/types/incident-ports.types';
import {
  LOG_TAIL_KEPT_CONTROLS,
  MESSAGE_KEPT_CONTROLS,
} from '../constants/incident-sanitizer.constants';
import type { SanitizerDraft } from '../types/incident-sanitizer.types';
import { firstReason } from '../utilities/quarantine-reason.utility';
import { sanitizeField } from '../utilities/sanitize-field.utility';

/**
 * The INCIDENT_SANITIZER port: what it returns is the only report text that is ever stored. VALIDATED means "nothing
 * suspicious was found", not "trusted": every reader still treats the text as data.
 */
@Injectable()
export class IncidentSanitizerService implements IncidentSanitizerPort {
  sanitize(input: IncidentSanitizerInput): SanitizedIncidentText {
    try {
      return this.combine(
        this.field(input.message, INCIDENT_MESSAGE_MAX_LENGTH, MESSAGE_KEPT_CONTROLS),
        this.field(input.logTail, INCIDENT_LOG_TAIL_MAX_LENGTH, LOG_TAIL_KEPT_CONTROLS),
      );
    } catch {
      // The error is not logged: it could quote the text it failed on (ADV-104).
      return {
        message: null,
        logTail: null,
        flags: [],
        trustStatus: IncidentTrustStatus.QUARANTINED,
        quarantineReason: IncidentQuarantineReason.SANITIZER_FAILED,
      };
    }
  }

  private field(
    text: string | null,
    maxLength: number,
    keptControls: ReadonlySet<string>,
  ): SanitizerDraft | null {
    return text === null ? null : sanitizeField(text, { maxLength, keptControls });
  }

  private combine(
    message: SanitizerDraft | null,
    logTail: SanitizerDraft | null,
  ): SanitizedIncidentText {
    const drafts = [message, logTail].filter((draft) => draft !== null);
    const quarantineReason = firstReason(drafts.flatMap((draft) => [...draft.reasons]));
    return {
      message: message?.text ?? null,
      logTail: logTail?.text ?? null,
      flags: [...new Set(drafts.flatMap((draft) => [...draft.flags]))],
      trustStatus:
        quarantineReason === null ? IncidentTrustStatus.VALIDATED : IncidentTrustStatus.QUARANTINED,
      quarantineReason,
    };
  }
}
