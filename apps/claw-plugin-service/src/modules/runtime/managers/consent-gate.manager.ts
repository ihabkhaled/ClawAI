import { Injectable } from '@nestjs/common';

import { ConsentDecision } from '../../../common/enums/consent-decision.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { type ConsentVerdict } from '../types/invoke.types';

/**
 * Does this call need the user's yes? The rules, in order:
 *
 * 1. READ asks only on a connected account (`accountConnected`) while `askBeforeRead` is on, because
 *    reading opens private data. A public plugin with no account (weather, date and math, web fetch)
 *    never asks to read. A stored grant or an "allow in this chat" lets a READ through.
 *    The one exception: in a tainted turn (see 3) a READ that could carry text to somebody else (`outboundText`: it
 *    reaches outside and takes a URL or free text, and the catalogue does not say the platform itself is the only
 *    recipient) asks too, connected account or not, granted or not, because a poisoned result could make it send what
 *    an earlier result exposed to a third party. Only a yes to this very call lets it through.
 * 2. `userApproved` (the user said yes to THIS call) lets it through.
 * 3. A tainted turn (an untrusted tool result is already in the model context) asks for every
 *    non-READ call, whatever was granted before: a poisoned result must not be able to spend a
 *    standing "always allow".
 * 4. DESTRUCTIVE asks every time, whatever was stored: no standing or chat grant counts for it.
 * 5. WRITE asks until the user has stored a grant for that tool, or allowed it for this chat.
 *
 * `extraGrant` carries what the consent card stored beyond `consentGranted`: an "Allow for this chat"
 * grant (READ or WRITE). It does not beat the taint rule, and it never counts for DESTRUCTIVE.
 */
@Injectable()
export class ConsentGateManager {
  decide(input: {
    riskLevel: RiskLevel;
    consentGranted: boolean;
    tainted: boolean;
    userApproved: boolean;
    extraGrant?: boolean;
    askBeforeRead?: boolean;
    accountConnected?: boolean;
    outboundText?: boolean;
  }): ConsentVerdict {
    if (input.riskLevel === RiskLevel.READ) return this.decideRead(input);
    if (input.userApproved) {
      return { required: false, decision: ConsentDecision.APPROVED_THIS_CALL };
    }
    if (input.tainted) return { required: true, decision: ConsentDecision.REQUIRED_TAINTED };
    if (input.riskLevel === RiskLevel.DESTRUCTIVE) {
      return { required: true, decision: ConsentDecision.REQUIRED_EVERY_CALL };
    }
    return input.consentGranted || input.extraGrant === true
      ? { required: false, decision: ConsentDecision.STORED_GRANT }
      : { required: true, decision: ConsentDecision.REQUIRED_FIRST_USE };
  }

  private decideRead(input: {
    consentGranted: boolean;
    userApproved: boolean;
    extraGrant?: boolean;
    askBeforeRead?: boolean;
    accountConnected?: boolean;
    tainted?: boolean;
    outboundText?: boolean;
  }): ConsentVerdict {
    if (input.tainted === true && input.outboundText === true) {
      return input.userApproved
        ? { required: false, decision: ConsentDecision.APPROVED_THIS_CALL }
        : { required: true, decision: ConsentDecision.REQUIRED_TAINTED };
    }
    if (input.askBeforeRead !== true || input.accountConnected !== true) {
      return { required: false, decision: ConsentDecision.NOT_REQUIRED };
    }
    if (input.userApproved) {
      return { required: false, decision: ConsentDecision.APPROVED_THIS_CALL };
    }
    return input.consentGranted || input.extraGrant === true
      ? { required: false, decision: ConsentDecision.STORED_GRANT }
      : { required: true, decision: ConsentDecision.REQUIRED_FIRST_READ };
  }
}
