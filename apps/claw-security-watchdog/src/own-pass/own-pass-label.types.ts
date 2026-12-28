/**
 * Types for labelling an event as our own work.
 *
 * A signed pass proves who was working and when. It never proves that a particular event was
 * that work, so the label is only ever a name attached to an alert: the alert keeps its
 * severity and is still delivered.
 */
import type { OwnPassActor, OwnPassPayload } from './own-pass.types';

/** A pass that already passed verification, with the address it was presented from. */
export type AcceptedPass = {
  pass: OwnPassPayload;
  /** The client address the pass was verified for; compared for web-scope events. */
  fromAddress: string;
};

/** What {@link ownWorkLabel} returns: the actor to name, or `null` when nothing may be claimed. */
export type OwnPassLabel = OwnPassActor | null;
