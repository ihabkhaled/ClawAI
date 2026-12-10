import type { RoutingMode } from '@/enums';
import type {
  CostConfidence,
  DomainTag,
  LatencyClass,
  ModalityKind,
  PrivacyClass,
  RouterModelLifecycle,
} from '@/enums/router-models.enum';
import type { WorkspaceChainRunStatus } from '@/enums/workspace-chain-run-status.enum';

/** Words for wire values that used to reach the screen as codes, and for the message details panel. */
export type CodeLabelsLocaleTranslation = {
  routingModes: Record<RoutingMode, string>;
  /** Ollama catalog and local frontier download jobs; both services' status sets. */
  pullStatus: {
    PENDING: string;
    IN_PROGRESS: string;
    RUNNING: string;
    INSTALLING: string;
    COMPLETED: string;
    FAILED: string;
    CANCELLED: string;
  };
  modelCategoryGeneral: string;
  /** A workspace automation run: its status, the fixed abort text and the refused resume. */
  chainRun: {
    statuses: Record<WorkspaceChainRunStatus, string>;
    aborted: string;
    notResumable: string;
    interrupted: string;
  };
  /** Refusals the API names by code. */
  apiErrors: { accountDeleted: string; archiveStagingFailed: string };
  messageDetails: {
    routerModel: string;
    routePath: string;
    progressSummary: string;
    step: string;
    actor: string;
    unknown: string;
    fallbackProvider: string;
    fallbackModel: string;
    decisionId: string;
    none: string;
    confidence: { High: string; Medium: string; Low: string };
    stages: {
      router: string;
      decision: string;
      research: string;
      tool: string;
      execution: string;
      fallback: string;
    };
    statuses: { completed: string; error: string };
  };
  /** The HuggingFace import dialog. `{count}` is a number of files. */
  huggingFace: {
    pickModel: string;
    viewOn: string;
    quantization: string;
    recommendedFile: string;
    noRecommendation: string;
    ggufFiles: string;
    sortTrending: string;
    sortDownloads: string;
    sortLikes: string;
    sortUpdated: string;
  };
  registry: {
    allProviders: string;
    allLifecycles: string;
    lifecycle: Record<RouterModelLifecycle, string>;
    privacy: Record<PrivacyClass, string>;
    costConfidence: Record<CostConfidence, string>;
    latencyClass: Record<LatencyClass, string>;
    modality: Record<ModalityKind, string>;
    domain: Record<DomainTag, string>;
    drawer: {
      loading: string;
      close: string;
      loadFailed: string;
      identity: string;
      economics: string;
      capabilities: string;
      overrides: string;
      modelKey: string;
      family: string;
      flags: string;
      local: string;
      cloud: string;
      inputCost: string;
      outputCost: string;
      costConfidence: string;
      costClass: string;
      contextWindow: string;
      modalitiesIn: string;
      modalitiesOut: string;
      domainTags: string;
      latencyP95: string;
      loadingOverrides: string;
      noOverrides: string;
      /** `{user}` is the id of whoever set the override. */
      setBy: string;
    };
  };
};
