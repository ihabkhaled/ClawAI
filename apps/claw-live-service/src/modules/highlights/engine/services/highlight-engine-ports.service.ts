import { Inject, Injectable, Optional } from '@nestjs/common';

import {
  HIGHLIGHT_DELETION_PORT,
  HIGHLIGHT_POLICY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { DeletionPort } from '../../contracts/ports/highlight-deletion.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';

/**
 * The ports of other Highlight modules the engine cannot work without. They are optional
 * injections: a missing one disables the engine, and never stops the process (Live Intelligence
 * runs in the same service).
 */
@Injectable()
export class HighlightEnginePortsService {
  constructor(
    @Optional() @Inject(HIGHLIGHT_POLICY_PORT) private readonly policyPort?: HighlightPolicyPort,
    @Optional() @Inject(HIGHLIGHT_DELETION_PORT) private readonly deletionPort?: DeletionPort,
  ) {}

  /** The names of the ports nobody provides. */
  missing(): string[] {
    const ports: [string, unknown][] = [
      [HIGHLIGHT_POLICY_PORT.description ?? 'policy', this.policyPort],
      [HIGHLIGHT_DELETION_PORT.description ?? 'deletion', this.deletionPort],
    ];
    return ports.filter(([, port]) => port === undefined).map(([name]) => name);
  }

  policy(): HighlightPolicyPort {
    if (this.policyPort === undefined) throw new Error('HIGHLIGHT_POLICY_PORT_MISSING');
    return this.policyPort;
  }

  deletion(): DeletionPort {
    if (this.deletionPort === undefined) throw new Error('HIGHLIGHT_DELETION_PORT_MISSING');
    return this.deletionPort;
  }
}
