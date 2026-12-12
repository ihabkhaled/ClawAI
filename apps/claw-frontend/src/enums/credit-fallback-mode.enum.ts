// Mirrors auth-service CreditFallbackMode: what a turn does when a paid model would
// use, or has used up, the user's credit (ADR-161). ASK answers from a free model and
// tells the user, with a link to this setting (new accounts). FALLBACK is shown as
// "Auto-free": the same swap with a small notice. STOP ends the turn with the credit message.
export enum CreditFallbackMode {
  Ask = 'ASK',
  Fallback = 'FALLBACK',
  Stop = 'STOP',
}
