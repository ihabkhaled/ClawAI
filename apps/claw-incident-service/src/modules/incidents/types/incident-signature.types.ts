/** What the signed text of a batch is built from. Everything but the nonce and timestamp is the server's own view. */
export type IncidentBatchSignatureInput = {
  method: string;
  /** `request.originalUrl`: path AND query string, so an added query breaks the signature. */
  path: string;
  /** Lower-case hex SHA-256 the SERVER computed over the received bytes. */
  bodySha256: string;
  /** The timestamp header exactly as received: ten digits, unix seconds. */
  timestamp: string;
  nonce: string;
  /** From the stored key row, not from the request body. */
  installationId: string;
  keyId: string;
};

export type IncidentRegisterSignatureInput = {
  challenge: string;
  installationId: string;
  publicKey: string;
};

export type IncidentRotateSignatureInput = {
  challenge: string;
  keyId: string;
  newPublicKey: string;
};

/** The four headers of a signed batch, already checked against their patterns. */
export type IncidentSignatureHeaders = {
  keyId: string;
  timestamp: string;
  nonce: string;
  signature: string;
};
