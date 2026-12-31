import { RoutingMode } from '../../../generated/prisma';
import { bestOfNMessageSchema } from '../dto/best-of-n-message.dto';
import { consensusMessageSchema } from '../dto/consensus-message.dto';
import { costEnsembleMessageSchema } from '../dto/cost-ensemble-message.dto';
import { decomposeTaskSchema } from '../dto/decompose-task.dto';
import { escalationChainMessageSchema } from '../dto/escalation-chain-message.dto';
import { parallelMessageSchema } from '../dto/parallel-message.dto';
import { pipelineMessageSchema } from '../dto/pipeline-message.dto';
import { repairMessageSchema } from '../dto/repair-message.dto';
import { rolePackMessageSchema } from '../dto/role-pack-message.dto';
import { verifyMessageSchema } from '../dto/verify-message.dto';
import { DeepResearchSurfaceKind } from '../enums/deep-research-surface-kind.enum';
import type { DeepResearchSurfaceSpec } from '../types/deep-research-surface.types';

function fixedLabel(text: string): () => string {
  return () => text;
}

function rolePackLabel(request: Record<string, unknown>): string {
  return `Role Pack [${String(request['pack'] ?? 'coding-team')}]`;
}

/** What each kind of surface is, in the order the surfaces are listed in the parity map. */
export const DEEP_RESEARCH_SURFACE_SPECS: ReadonlyMap<
  DeepResearchSurfaceKind,
  DeepResearchSurfaceSpec
> = new Map<DeepResearchSurfaceKind, DeepResearchSurfaceSpec>([
  [
    DeepResearchSurfaceKind.COMPARE,
    {
      label: fixedLabel('Compare'),
      routingMode: RoutingMode.MANUAL_MODEL,
      schema: parallelMessageSchema,
    },
  ],
  [
    DeepResearchSurfaceKind.CONSENSUS,
    {
      label: fixedLabel('Consensus'),
      routingMode: RoutingMode.MANUAL_MODEL,
      schema: consensusMessageSchema,
    },
  ],
  [
    DeepResearchSurfaceKind.ESCALATION,
    {
      label: fixedLabel('Escalation'),
      routingMode: RoutingMode.MANUAL_MODEL,
      schema: escalationChainMessageSchema,
    },
  ],
  [
    DeepResearchSurfaceKind.REPAIR,
    {
      label: fixedLabel('Repair'),
      routingMode: RoutingMode.MANUAL_MODEL,
      schema: repairMessageSchema,
    },
  ],
  [
    DeepResearchSurfaceKind.DECOMPOSE,
    {
      label: fixedLabel('Decompose'),
      routingMode: RoutingMode.MANUAL_MODEL,
      schema: decomposeTaskSchema,
    },
  ],
  [
    DeepResearchSurfaceKind.BEST_OF_N,
    { label: fixedLabel('Best-of-N'), routingMode: RoutingMode.AUTO, schema: bestOfNMessageSchema },
  ],
  [
    DeepResearchSurfaceKind.VERIFY,
    { label: fixedLabel('Verify'), routingMode: RoutingMode.AUTO, schema: verifyMessageSchema },
  ],
  [
    DeepResearchSurfaceKind.COST_ENSEMBLE,
    {
      label: fixedLabel('Cost Ensemble'),
      routingMode: RoutingMode.AUTO,
      schema: costEnsembleMessageSchema,
    },
  ],
  [
    DeepResearchSurfaceKind.ROLE_PACK,
    { label: rolePackLabel, routingMode: RoutingMode.AUTO, schema: rolePackMessageSchema },
  ],
  [
    DeepResearchSurfaceKind.PIPELINE,
    {
      label: fixedLabel('Pipeline'),
      routingMode: RoutingMode.MANUAL_MODEL,
      schema: pipelineMessageSchema,
    },
  ],
]);

/** Fields of a send that belong to the job, not to the run: they are never kept for the run. */
export const DEEP_RESEARCH_SURFACE_SEND_ONLY_FIELDS: readonly string[] = [
  'content',
  'confirmedPaid',
  'confirmedPriceMicroUsd',
  'budgetMicroUsd',
  'deepResearchOptions',
  'clientRequestId',
  'smallerReport',
  'focus',
  'disclosureConsent',
  'languageScope',
  'researchLanguages',
  'dateScope',
  'dateFrom',
  'dateTo',
];

// invariant(wire): a stored transcript keeps a short line per source, never the page text the models were given.
export const DEEP_RESEARCH_SURFACE_TRANSCRIPT_NOTE_CHARS = 240;

/** `Deep research` as the provider name the sources panel shows. */
export const DEEP_RESEARCH_SURFACE_PROVIDER_NAME = 'Deep research';

// invariant(wire): the request's own default (`maxSubTasks` of a decompose), used when a client leaves it out.
export const DEEP_RESEARCH_SURFACE_DECOMPOSE_DEFAULT_SUB_TASKS = 3;
// invariant(wire): the request's own default (`n` of a best of N), used when a client leaves it out.
export const DEEP_RESEARCH_SURFACE_BEST_OF_N_DEFAULT_CANDIDATES = 3;
// invariant(math): a verifier run is the answer plus its check, two model calls.
export const DEEP_RESEARCH_SURFACE_VERIFY_RUNS = 2;
