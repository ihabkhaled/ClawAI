/**
 * Thrown by a handler to say "this one is not mine to finish, give it to another consumer". The
 * message goes back to its queue unchanged: no retry counted, no dead letter, no delay. A service
 * that is shutting down uses it for work it has not begun or cannot end in time.
 */
export class DeferDeliveryError extends Error {
  constructor(reason = 'delivery handed back') {
    super(reason);
    this.name = 'DeferDeliveryError';
  }
}
