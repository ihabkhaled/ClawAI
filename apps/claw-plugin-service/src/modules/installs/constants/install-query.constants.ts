/** What an install read takes from its pinned version and its credential. The ciphertext is never read. */
export const INSTALL_VERSION_COLUMNS = ['id', 'version', 'manifest'] as const;

export const INSTALL_CREDENTIAL_COLUMNS = ['kind', 'updatedAt'] as const;
