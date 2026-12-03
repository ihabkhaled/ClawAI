/** What auth-service says about an account a deletion names. Only GONE allows a removal. */
export enum AccountStanding {
  GONE = 'GONE',
  EXISTS = 'EXISTS',
  UNKNOWN = 'UNKNOWN',
}
