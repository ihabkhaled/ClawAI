import { connect, type TLSSocket } from 'node:tls';

import type { CertExpiryCheck, CertExpiryFetcher } from './types.js';

const DEFAULT_PORT = 443;
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 10_000;

/**
 * Fetches live TLS certificate expiry via a real handshake (`node:tls`).
 * This is the production `CertExpiryFetcher`; tests should inject a fake
 * instead of opening real sockets.
 */
export class TlsCertExpiryFetcher implements CertExpiryFetcher {
  private readonly port: number;
  private readonly timeoutMs: number;

  constructor(port: number = DEFAULT_PORT, timeoutMs: number = DEFAULT_HANDSHAKE_TIMEOUT_MS) {
    this.port = port;
    this.timeoutMs = timeoutMs;
  }

  async fetchExpiry(domain: string): Promise<CertExpiryCheck> {
    const checkedAt = new Date();
    try {
      const expiresAt = await this.handshake(domain);
      return { domain, expiresAt, checkedAt };
    } catch (error) {
      return {
        domain,
        expiresAt: null,
        checkedAt,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private handshake(domain: string): Promise<Date> {
    return new Promise<Date>((resolve, reject): void => {
      const socket: TLSSocket = connect(
        { host: domain, port: this.port, servername: domain, timeout: this.timeoutMs },
        (): void => {
          const certificate = socket.getPeerCertificate();
          socket.end();
          if (!certificate?.valid_to) {
            reject(new Error(`peer certificate for ${domain} had no valid_to field`));
            return;
          }
          resolve(new Date(certificate.valid_to));
        },
      );
      const onError = (error: Error): void => {
        socket.destroy();
        reject(error);
      };
      socket.once('timeout', (): void =>
        onError(new Error(`TLS handshake with ${domain} timed out`)),
      );
      socket.once('error', onError);
    });
  }
}
