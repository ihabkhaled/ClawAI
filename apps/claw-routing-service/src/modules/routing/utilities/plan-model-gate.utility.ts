import { ALL_MODELS_HIDDEN_KEY } from '@claw/shared-constants';
import { mediaPriceConnector, modelMatchKey } from '@claw/shared-utilities';
import { RoutingMode } from '../../../generated/prisma';
import {
  PICTURE_ROUTE_PROVIDER_PREFIX,
  UNRESTRICTED_PLAN_ACCESS_MODES,
  VIDEO_ROUTE_PROVIDER_PREFIX,
} from '../constants/plan-gate.constants';
import { FILE_GENERATION_PROVIDER, UNAVAILABLE_PROVIDER } from '../constants/routing.constants';
import {
  type PlanGateFields,
  type RoutingContext,
  type RoutingDecisionResult,
} from '../types/routing.types';
import { type PlanModelGateResult } from '../types/plan-model-gate.types';
import { catalogMatchKey } from './cloud-router-candidates.utility';

// Filters a routing decision against a plan's allowed "provider/model" keys.
//
// An empty allowedModels array used to mean "no restriction". That is correct
// only for a plan in ALLOW_ALL mode, which sends an empty list deliberately as
// a fast path. For every other plan an empty list means the plan grants NO
// models — and those plans were being handed the entire catalogue, which is the
// exact inversion of what the operator configured. The mode decides now, not
// the emptiness.
//
// If the primary is forbidden but an allowed fallback exists, promote the first
// allowed fallback to primary. If the plan allows none of the candidates, the
// decision comes back unchanged with outcome 'unsatisfiable'. THE CALLER MUST
// NOT PUBLISH THAT for a model routing chose (`mustHonourPlan`): chat-service
// dials a web AUTO decision without asking the plan again.
export function applyPlanModelGate(
  decision: RoutingDecisionResult,
  allowedModels: string[],
  unrestricted = false,
  allowedCostClasses?: string[],
  costClassOf?: (provider: string, model: string) => string | undefined,
  deniedModels: readonly string[] = [],
  creditUnlockedModels: readonly string[] = [],
): PlanModelGateResult {
  if (unrestricted && deniedModels.length === 0 && creditUnlockedModels.length === 0) {
    return { decision, outcome: 'unrestricted', excludedCandidates: 0 };
  }
  const totalCandidates = 1 + (decision.fallbackChain ?? []).length;
  if (!unrestricted && allowedModels.length === 0 && allowedCostClasses === undefined) {
    // A restricted plan with nothing on its list authorizes nothing.
    return { decision, outcome: 'unsatisfiable', excludedCandidates: totalCandidates };
  }
  // Match keys, as the candidate path uses: `models/gemini-x` and `gemini-x`
  // are one model, and a `local-ollama` pick is the catalog's `OLLAMA` row.
  const allowed = new Set(allowedModels.map(planEntryMatchKey));
  const classes = new Set(allowedCostClasses ?? []);
  const denied = new Set(deniedModels);
  // Open only because of bought credit: allowed for the model the user picked by hand, in every access mode, and
  // never for a fallback or for a choice routing made.
  const unlocked = new Set(creditUnlockedModels);
  const byHand = decision.routingMode === RoutingMode.MANUAL_MODEL;
  const isAllowed = (provider: string, model: string, isPick = false): boolean => {
    const keys = planMatchKeys(provider, model);
    if (denied.has(ALL_MODELS_HIDDEN_KEY) || keys.some((key) => denied.has(key))) {
      return false;
    }
    const opened = keys.some((key) => unlocked.has(key));
    if (opened && !(isPick && byHand)) {
      return false;
    }
    if (unrestricted) {
      return true;
    }
    if (allowedCostClasses !== undefined) {
      const costClass = costClassOf?.(provider, model);
      // `opened` is left here only for the model picked by hand, which may be outside the classes.
      return costClass !== undefined && (opened || classes.has(costClass));
    }
    return keys.some((key) => allowed.has(key));
  };
  const filteredChain = (decision.fallbackChain ?? []).filter((e) =>
    isAllowed(e.provider, e.model),
  );

  const excludedFallbacks = (decision.fallbackChain ?? []).length - filteredChain.length;

  if (isAllowed(decision.selectedProvider, decision.selectedModel, true)) {
    return {
      decision: { ...decision, fallbackChain: filteredChain },
      outcome: 'allowed',
      excludedCandidates: excludedFallbacks,
    };
  }

  const promoted = filteredChain[0];
  if (promoted) {
    return {
      decision: {
        ...decision,
        selectedProvider: promoted.provider,
        selectedModel: promoted.model,
        fallbackChain: filteredChain.slice(1),
      },
      outcome: 'promoted',
      // The rejected primary counts as excluded alongside the filtered chain.
      excludedCandidates: excludedFallbacks + 1,
    };
  }

  return { decision, outcome: 'unsatisfiable', excludedCandidates: totalCandidates };
}

/** Every name a plan may know a model by: its own, its catalog row, and the connector of a media adapter. */
function planMatchKeys(provider: string, model: string): string[] {
  return [
    modelMatchKey(provider, model),
    catalogMatchKey({ provider, model }),
    modelMatchKey(mediaPriceConnector(provider), model),
  ];
}

/** A plan entry is `provider/model` as a catalog match key; the model id may itself contain slashes. */
export function planEntryMatchKey(entry: string): string {
  const slash = entry.indexOf('/');
  return modelMatchKey(entry.slice(0, slash), entry.slice(slash + 1));
}

export function isUnrestrictedPlanMode(modelAccessMode: string | undefined): boolean {
  return modelAccessMode !== undefined && UNRESTRICTED_PLAN_ACCESS_MODES.has(modelAccessMode);
}

/** The sender's plan as the router context carries it, so a choice is made inside it. */
export function planContextOf(
  plan: PlanGateFields,
): Pick<
  RoutingContext,
  | 'allowedModels'
  | 'allowedCostClasses'
  | 'modelAccessAllowAll'
  | 'deniedModels'
  | 'creditUnlockedModels'
> {
  const { modelAccessMode, allowedModels, deniedModels, creditUnlockedModels } = plan;
  return {
    allowedModels,
    allowedCostClasses:
      modelAccessMode === 'ALLOW_COST_CLASSES' ? plan.allowedCostClasses : undefined,
    modelAccessAllowAll: isUnrestrictedPlanMode(modelAccessMode),
    deniedModels,
    creditUnlockedModels,
  };
}

/** A video or file route, or no route at all: it names no model a plan could list. */
export function isCapabilityRoute(provider: string): boolean {
  return (
    provider === FILE_GENERATION_PROVIDER ||
    provider === UNAVAILABLE_PROVIDER ||
    provider.startsWith(VIDEO_ROUTE_PROVIDER_PREFIX)
  );
}

export function isPictureRoute(provider: string): boolean {
  return provider.startsWith(PICTURE_ROUTE_PROVIDER_PREFIX);
}

/** Whether a decision still names the model the user picked. A picked chat model asked for a picture does not. */
export function isUserPick(
  decision: RoutingDecisionResult,
  { forcedProvider, forcedModel }: Pick<RoutingContext, 'forcedProvider' | 'forcedModel'>,
): boolean {
  return (
    decision.routingMode === RoutingMode.MANUAL_MODEL &&
    forcedProvider !== undefined &&
    forcedModel !== undefined &&
    modelMatchKey(mediaPriceConnector(forcedProvider), forcedModel) ===
      modelMatchKey(mediaPriceConnector(decision.selectedProvider), decision.selectedModel)
  );
}

/**
 * Whether an unsatisfiable decision must be replaced. It must when ROUTING chose
 * the model (every mode but MANUAL_MODEL: chat-service checked a picked model at
 * send) and the event carries a plan that restricts models. A mode this build
 * does not know counts as restricting. An event with neither a mode nor a list
 * carries no plan, and is published as before.
 */
export function mustHonourPlan(
  decision: RoutingDecisionResult,
  modelAccessMode: string | undefined,
  allowedModels: readonly string[],
  deniedModels: readonly string[] = [],
  creditUnlockedModels: readonly string[] = [],
): boolean {
  if (decision.routingMode === RoutingMode.MANUAL_MODEL) return false;
  if (deniedModels.length > 0 || creditUnlockedModels.length > 0) return true;
  return modelAccessMode === undefined
    ? allowedModels.length > 0
    : !isUnrestrictedPlanMode(modelAccessMode);
}
