/**
 * What a plan says about a product feature. When it is off the administrator
 * chooses HIDDEN (not shown at all) or LOCKED (shown with an upgrade offer).
 * A role denial is always HIDDEN.
 */
export enum FeatureAccessState {
  ENABLED = 'ENABLED',
  LOCKED = 'LOCKED',
  HIDDEN = 'HIDDEN',
}
