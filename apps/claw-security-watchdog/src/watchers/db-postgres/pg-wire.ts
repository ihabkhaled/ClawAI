import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import net from 'node:net';

/**
 * A deliberately tiny, read-only Postgres client (simple-query protocol, text results, no TLS).
 * The watchdog needs only `SELECT`s against catalog views over the docker-internal network, and
 * adding a driver to this service would widen its supply chain for no gain. It supports the three
 * password methods Postgres can ask for (scram-sha-256, md5, cleartext) and nothing else.
 */

export interface PgConnectionTarget {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  /** Short label used in events instead of the host (never carries the password). */
  label: string;
}

export type PgRow = Record<string, string | null>;

const DEFAULT_TIMEOUT_MS = 8_000;
const PROTOCOL_VERSION_3 = 196_608;

interface PgMessage {
  type: string;
  payload: Buffer;
}

/** Parses `postgres://user:pass@host:port/db` into a target. Throws on a malformed URL. */
export function parsePostgresUrl(rawUrl: string): PgConnectionTarget {
  const url = new URL(rawUrl);
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('not a postgres:// URL');
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, '')) || 'postgres';
  return {
    host: url.hostname,
    port: url.port === '' ? 5432 : Number.parseInt(url.port, 10),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    label: `${url.hostname}/${database}`,
  };
}

function int32(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeInt32BE(value, 0);
  return buffer;
}

function frame(type: string, body: Buffer): Buffer {
  return Buffer.concat([Buffer.from(type, 'latin1'), int32(body.length + 4), body]);
}

function cstring(value: string): Buffer {
  return Buffer.concat([Buffer.from(value, 'utf8'), Buffer.from([0])]);
}

function xor(a: Buffer, b: Buffer): Buffer {
  return Buffer.from(a.map((byte, index) => byte ^ (b.at(index) ?? 0)));
}

function hmac(key: Buffer, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function errorText(payload: Buffer): string {
  const fields = payload.toString('utf8').split('\0');
  const message = fields.find((field) => field.startsWith('M'));
  return message === undefined ? 'postgres error' : message.slice(1);
}

function ignoreError(): void {
  // A socket being torn down on purpose may still report an error; it is not actionable.
}

export class PgConnection {
  private socket: net.Socket | null = null;
  private buffer: Buffer = Buffer.alloc(0);
  private readonly queue: PgMessage[] = [];
  private waiter: { resolve: (m: PgMessage) => void; reject: (e: Error) => void } | null = null;
  private failure: Error | null = null;

  constructor(
    private readonly target: PgConnectionTarget,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ) {}

  async connect(): Promise<void> {
    const socket = net.createConnection({ host: this.target.host, port: this.target.port });
    this.socket = socket;
    socket.setTimeout(this.timeoutMs);
    socket.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.drain();
    });
    socket.on('error', (error: Error) => this.fail(error));
    socket.on('timeout', () => this.fail(new Error('postgres socket timeout')));
    socket.on('close', () => this.fail(new Error('postgres connection closed')));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    socket.setTimeout(0);

    const startup = Buffer.concat([
      int32(PROTOCOL_VERSION_3),
      cstring('user'),
      cstring(this.target.user),
      cstring('database'),
      cstring(this.target.database),
      cstring('application_name'),
      cstring('claw-security-watchdog'),
      Buffer.from([0]),
    ]);
    socket.write(Buffer.concat([int32(startup.length + 4), startup]));
    await this.authenticate();
  }

  /** Runs one read-only statement and returns its rows as text. */
  async query(sql: string): Promise<PgRow[]> {
    this.write(frame('Q', cstring(sql)));
    let columns: string[] = [];
    const rows: PgRow[] = [];
    let errorMessage: string | null = null;
    for (;;) {
      const message = await this.next();
      if (message.type === 'T') {
        columns = parseRowDescription(message.payload);
      } else if (message.type === 'D') {
        rows.push(parseDataRow(message.payload, columns));
      } else if (message.type === 'E') {
        errorMessage = errorText(message.payload);
      } else if (message.type === 'Z') {
        break;
      }
    }
    if (errorMessage !== null) {
      throw new Error(errorMessage);
    }
    return rows;
  }

  close(): void {
    const socket = this.socket;
    this.socket = null;
    if (socket !== null) {
      socket.removeAllListeners('close');
      socket.on('error', ignoreError);
      socket.destroy();
    }
  }

  private write(data: Buffer): void {
    if (this.socket === null || this.failure !== null) {
      throw this.failure ?? new Error('postgres connection is closed');
    }
    this.socket.write(data);
  }

  private fail(error: Error): void {
    this.failure ??= error;
    const waiting = this.waiter;
    this.waiter = null;
    waiting?.reject(this.failure);
    this.socket?.destroy();
  }

  private drain(): void {
    while (this.buffer.length >= 5) {
      const length = this.buffer.readInt32BE(1);
      if (this.buffer.length < length + 1) {
        return;
      }
      const message: PgMessage = {
        type: String.fromCharCode(this.buffer[0] ?? 0),
        payload: this.buffer.subarray(5, length + 1),
      };
      this.buffer = this.buffer.subarray(length + 1);
      const waiting = this.waiter;
      if (waiting === null) {
        this.queue.push(message);
      } else {
        this.waiter = null;
        waiting.resolve(message);
      }
    }
  }

  private next(): Promise<PgMessage> {
    const queued = this.queue.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }
    if (this.failure !== null) {
      return Promise.reject(this.failure);
    }
    // The idle timeout only runs while a reply is awaited: a pooled connection may sit idle between polls.
    this.socket?.setTimeout(this.timeoutMs);
    return new Promise<PgMessage>((resolve, reject) => {
      this.waiter = {
        resolve: (message) => {
          this.socket?.setTimeout(0);
          resolve(message);
        },
        reject,
      };
    });
  }

  private async authenticate(): Promise<void> {
    let scram: ScramState | undefined;
    for (;;) {
      const message = await this.next();
      if (message.type === 'E') {
        throw new Error(errorText(message.payload));
      }
      if (message.type === 'Z') {
        return;
      }
      if (message.type !== 'R') {
        continue;
      }
      const code = message.payload.readInt32BE(0);
      if (code === 0) {
        continue;
      }
      if (code === 3) {
        this.write(frame('p', cstring(this.target.password)));
      } else if (code === 5) {
        const salt = message.payload.subarray(4, 8);
        const inner = createHash('md5')
          .update(this.target.password + this.target.user)
          .digest('hex');
        const outer = createHash('md5').update(inner).update(salt).digest('hex');
        this.write(frame('p', cstring(`md5${outer}`)));
      } else if (code === 10) {
        scram = startScram();
        const initial = Buffer.from(scram.clientFirst, 'utf8');
        this.write(
          frame('p', Buffer.concat([cstring('SCRAM-SHA-256'), int32(initial.length), initial])),
        );
      } else if (code === 11 && scram !== undefined) {
        const response = continueScram(
          scram,
          message.payload.subarray(4).toString('utf8'),
          this.target.password,
        );
        scram.expectedServerSignature = response.serverSignature;
        this.write(frame('p', Buffer.from(response.clientFinal, 'utf8')));
      } else if (code === 12 && scram !== undefined) {
        const final = message.payload.subarray(4).toString('utf8');
        if (final !== `v=${scram.expectedServerSignature}`) {
          throw new Error('postgres server signature mismatch');
        }
      } else {
        throw new Error(`unsupported postgres authentication method ${code}`);
      }
    }
  }
}

interface ScramState {
  clientNonce: string;
  clientFirstBare: string;
  clientFirst: string;
  expectedServerSignature: string;
}

function startScram(): ScramState {
  const clientNonce = randomBytes(18).toString('base64');
  const clientFirstBare = `n=,r=${clientNonce}`;
  return {
    clientNonce,
    clientFirstBare,
    clientFirst: `n,,${clientFirstBare}`,
    expectedServerSignature: '',
  };
}

function continueScram(
  state: ScramState,
  serverFirst: string,
  password: string,
): { clientFinal: string; serverSignature: string } {
  const parts = new Map(
    serverFirst.split(',').map((part) => [part.slice(0, 1), part.slice(2)] as const),
  );
  const nonce = parts.get('r') ?? '';
  const salt = Buffer.from(parts.get('s') ?? '', 'base64');
  const iterations = Number.parseInt(parts.get('i') ?? '0', 10);
  if (!nonce.startsWith(state.clientNonce) || iterations < 1) {
    throw new Error('invalid postgres SCRAM challenge');
  }
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const clientKey = hmac(salted, 'Client Key');
  const storedKey = createHash('sha256').update(clientKey).digest();
  const withoutProof = `c=biws,r=${nonce}`;
  const authMessage = `${state.clientFirstBare},${serverFirst},${withoutProof}`;
  const proof = xor(clientKey, hmac(storedKey, authMessage));
  const serverKey = hmac(salted, 'Server Key');
  return {
    clientFinal: `${withoutProof},p=${proof.toString('base64')}`,
    serverSignature: hmac(serverKey, authMessage).toString('base64'),
  };
}

function parseRowDescription(payload: Buffer): string[] {
  const count = payload.readInt16BE(0);
  const names: string[] = [];
  let offset = 2;
  for (let index = 0; index < count; index += 1) {
    const end = payload.indexOf(0, offset);
    names.push(payload.subarray(offset, end).toString('utf8'));
    offset = end + 1 + 18;
  }
  return names;
}

function parseDataRow(payload: Buffer, columns: readonly string[]): PgRow {
  const count = payload.readInt16BE(0);
  const entries: [string, string | null][] = [];
  let offset = 2;
  for (let index = 0; index < count; index += 1) {
    const length = payload.readInt32BE(offset);
    offset += 4;
    const name = columns.at(index) ?? String(index);
    if (length < 0) {
      entries.push([name, null]);
    } else {
      entries.push([name, payload.subarray(offset, offset + length).toString('utf8')]);
      offset += length;
    }
  }
  return Object.fromEntries(entries);
}
