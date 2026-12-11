// The one place the exposure check touches the network. Certificate checking stays on for every
// connection: an invalid certificate is a finding, read from the handshake error.
import { request } from 'node:https';
import { connect as connectTcp } from 'node:net';
import { connect as connectTls, type ConnectionOptions } from 'node:tls';

import {
  EXPOSURE_BODY_LIMIT_BYTES,
  EXPOSURE_PORT_TIMEOUT_MS,
  EXPOSURE_REQUEST_TIMEOUT_MS,
} from './exposure.constants';
import type { ExposureProbes, ExposureResponse, ExposureTlsFacts } from './exposure.types';
import { EXPOSURE_USER_AGENT } from './is-exposure-probe';

function isPortOpen(hostname: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connectTcp({ host: hostname, port });
    const finish = (open: boolean): void => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(EXPOSURE_PORT_TIMEOUT_MS, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

function tlsFacts(hostname: string, extra: ConnectionOptions = {}): Promise<ExposureTlsFacts> {
  return new Promise((resolve) => {
    const socket = connectTls({ host: hostname, port: 443, servername: hostname, ...extra });
    const finish = (facts: ExposureTlsFacts): void => {
      socket.destroy();
      resolve(facts);
    };
    const failed = (error: string): void => finish({ protocol: null, expiresAt: null, error });
    socket.setTimeout(EXPOSURE_REQUEST_TIMEOUT_MS, () => failed('ETIMEDOUT'));
    socket.once('error', (error: NodeJS.ErrnoException) => failed(error.code ?? error.message));
    socket.once('secureConnect', () => {
      const validTo = socket.getPeerCertificate().valid_to;
      const expires = validTo ? new Date(validTo) : null;
      finish({
        protocol: socket.getProtocol(),
        expiresAt:
          expires === null || Number.isNaN(expires.getTime()) ? null : expires.toISOString(),
        error: null,
      });
    });
  });
}

/** Offers only the retired protocols; a completed handshake means the server still takes them. */
async function acceptsLegacyTls(hostname: string): Promise<boolean> {
  const facts = await tlsFacts(hostname, {
    minVersion: 'TLSv1',
    maxVersion: 'TLSv1.1',
    // OpenSSL 3 refuses these protocols on its own side at the default security level.
    ciphers: 'DEFAULT@SECLEVEL=0',
  });
  return facts.error === null;
}

function toHeaders(raw: NodeJS.Dict<string | string[]>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(raw).map(([name, value]) => [
      name.toLowerCase(),
      Array.isArray(value) ? value.join(', ') : (value ?? ''),
    ]),
  );
}

/** One GET, no redirect followed, only the first bytes of the body read. */
function get(hostname: string, path: string): Promise<ExposureResponse> {
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: hostname,
        port: 443,
        path,
        method: 'GET',
        servername: hostname,
        headers: { 'user-agent': EXPOSURE_USER_AGENT, accept: '*/*' },
        signal: AbortSignal.timeout(EXPOSURE_REQUEST_TIMEOUT_MS),
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const done = (): void => {
          resolve({
            status: response.statusCode ?? 0,
            headers: toHeaders(response.headers),
            body: Buffer.concat(chunks).subarray(0, EXPOSURE_BODY_LIMIT_BYTES).toString('utf8'),
          });
          response.destroy();
        };
        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= EXPOSURE_BODY_LIMIT_BYTES) done();
        });
        response.once('end', done);
        response.once('error', reject);
      },
    );
    outgoing.once('error', reject);
    outgoing.end();
  });
}

export const networkProbes: ExposureProbes = {
  isPortOpen,
  handshake: (hostname) => tlsFacts(hostname),
  acceptsLegacyTls,
  get,
};
