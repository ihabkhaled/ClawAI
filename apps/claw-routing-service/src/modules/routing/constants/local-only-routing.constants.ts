import { RoutingMode } from '../../../generated/prisma';

/** Routing modes whose prompt may never reach a model outside the operator's own runtime. */
export const LOCAL_ONLY_ROUTING_MODES: ReadonlySet<RoutingMode> = new Set([
  RoutingMode.LOCAL_ONLY,
  RoutingMode.PRIVACY_FIRST,
]);

/** An Ollama tag such as `kimi-k2.6:cloud` or `x:120b-cloud`: the runtime forwards it to a host. */
export const CLOUD_FORWARDED_MODEL_TAG_PATTERN = /[:-]cloud$/iu;

export const PRIVACY_FIRST_REFUSAL_REASON_TAG = 'privacy_first_no_local_model';

export const PRIVACY_REPLAY_REFUSED_MESSAGE =
  'This message was sent in a local-only mode, so it is not replayed against the cloud router.';

/** English fallback for a caller without its own copy; the UI translates the code. */
export const PRIVACY_FIRST_REFUSAL_MESSAGE =
  'Privacy-first mode only uses models on this server, and no local model is available. Start a local model or choose another routing mode.';
