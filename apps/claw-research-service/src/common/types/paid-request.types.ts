/** One network request about to be sent: say it left, or give back what was held for it. */
export type PaidRequestTicket = {
  sent: () => void;
  notSent: () => Promise<void>;
};

/** Asked before every network request of a call that pays from its own budget. Throws when it may not be sent. */
export type PaidRequestGate = {
  open: () => Promise<PaidRequestTicket>;
  /** One request already sent is not the owner's to pay: it brought nothing, or it went to a free engine. */
  unpaid: () => void;
};
