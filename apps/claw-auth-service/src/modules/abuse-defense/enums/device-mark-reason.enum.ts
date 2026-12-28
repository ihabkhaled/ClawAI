/** Why a device hash was marked. Stored on the mark and shown to administrators only. */
export enum DeviceMarkReason {
  /** An administrator banned the account for life. */
  ADMIN_LIFETIME_BAN = 'ADMIN_LIFETIME_BAN',
  /** The account was already banned for life when this feature shipped (seeded backfill). */
  BACKFILL_LIFETIME_BAN = 'BACKFILL_LIFETIME_BAN',
  /**
   * The device carried out an attack and is refused sign-in and sign-up until the mark's
   * `expiresAt`. Unlike a lifetime ban it never flags an existing account and can be lifted by
   * expiry alone.
   */
  ATTACK_BLOCK = 'ATTACK_BLOCK',
}
