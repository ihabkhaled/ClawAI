/** `metadata.replyChoice` on each lane of a comparison the user picked from: a `ReplyChoiceState`. */
export const REPLY_CHOICE_METADATA_KEY = 'replyChoice';
/** Added on read, never stored: this lane can be picked now. */
export const CAN_PICK_REPLY_METADATA_KEY = 'canPickReply';
// invariant(wire): shape of the block or message contract both ends agree on.
export const REPLY_CHOICE_MIN_LANES = 2;

export const REPLY_CHOICE_OFF_CODE = 'REPLY_CHOICE_OFF';
export const REPLY_CHOICE_CLOSED_CODE = 'REPLY_CHOICE_CLOSED';
export const REPLY_NOT_PICKABLE_CODE = 'REPLY_NOT_PICKABLE';
