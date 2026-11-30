/**
 * Why routing refused a turn for a reason that is not about money or the plan. Sent on
 * `message.routed` as `routingRefusalCode`, beside the billing codes the plan gate uses.
 */
export enum RoutingRefusalCode {
  /** Privacy-first never sends a prompt to a cloud model, and no local model is available. */
  PRIVACY_FIRST_NO_LOCAL_MODEL = 'PRIVACY_FIRST_NO_LOCAL_MODEL',
}
