/**
 * Public keys the watchdog verifies own-pass signatures against, by actor.
 *
 * Empty on purpose: a pass is only accepted once the matching public key is configured here, so
 * shipping this file with nothing in it refuses every pass instead of trusting an unlisted key.
 * Each entry has an end date at most 180 days ahead, so keys are rotated. To rotate, add the new key
 * beside the old one, deploy, then remove the old one (runbook-watchdog-own-work-pass.md).
 *
 * The private keys never leave the signer's machine (`scripts/watchdog/own-pass.mjs`); this file
 * only ever holds public halves, so committing a filled-in version is safe.
 */
import type { OwnPassPublicKeys } from './own-pass.types';

/**
 * The signers on the owner's PC, and `deploy`: the server's own key, for deploys and backups.
 */
export const OWN_PASS_PUBLIC_KEYS: OwnPassPublicKeys = {
  owner: [
    {
      validUntil: '2027-06-26',
      publicKey: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAJpWM9q6Ef6mPBTICGHky4rJIgteJ1BJTjwkIRNzCN9M=
-----END PUBLIC KEY-----
`,
    },
  ],
  claude: [
    {
      validUntil: '2027-06-26',
      publicKey: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEARZXYrj6CH8wJ0p0xYB2Nd5ImaKh87PE1QvHjCqcK9jE=
-----END PUBLIC KEY-----
`,
    },
  ],
  'clawai-agent': [
    {
      validUntil: '2027-06-26',
      publicKey: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA3g6EBh2w4C/yP8dRPGl6J7dvFT/jQMmOnkI0+us4udo=
-----END PUBLIC KEY-----
`,
    },
  ],
  deploy: [
    {
      validUntil: '2027-06-26',
      publicKey: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEArfn+lbDAgnCRxWPfwjEPdG1SYsRPj1A65vqf7hi++/E=
-----END PUBLIC KEY-----
`,
    },
  ],
  codex: [
    {
      validUntil: '2027-06-26',
      publicKey: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAvQlXczcwDXqCW1tsX05kK2C5vKjMd3G/m47L3aYEiqk=
-----END PUBLIC KEY-----
`,
    },
  ],
};
