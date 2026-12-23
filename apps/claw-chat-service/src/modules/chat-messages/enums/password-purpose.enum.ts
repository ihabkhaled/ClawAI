/** What a password in a message is for. */
export enum PasswordPurpose {
  /** It locks the file that is made. */
  LOCK = 'LOCK',
  /** It opens the file that came. */
  OPEN = 'OPEN',
  /** It belongs to something the file is about, like the Wi-Fi of a sign, and is content. */
  PRINTED = 'PRINTED',
  /** The words do not say. */
  UNSURE = 'UNSURE',
}
