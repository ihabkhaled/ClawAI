/**
 * A whole product feature an administrator can switch per plan and per role.
 * Public Thread reading, comments, likes and shares are never one of these:
 * only Thread GENERATION can be switched off.
 */
export enum ProductFeature {
  LIVE_VIDEOS = 'LIVE_VIDEOS',
  HIGHLIGHTS = 'HIGHLIGHTS',
  THREAD_GENERATION = 'THREAD_GENERATION',
}
