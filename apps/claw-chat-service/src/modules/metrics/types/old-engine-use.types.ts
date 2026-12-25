import type { OldEngineEvent } from '../../../common/enums/old-engine-event.enum';

export type OldEngineMetric = {
  readonly event: OldEngineEvent;
  readonly name: string;
  readonly help: string;
};
