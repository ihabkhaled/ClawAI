import net from 'node:net';

/**
 * A minimal RESP2 client for the watchdog's read-only Redis monitoring user. It sends
 * `AUTH`, `PING`, `INFO`, `CLIENT LIST`, `ACL LIST`, `ACL LOG` and nothing else, so a driver
 * would only add supply chain. Replies are decoded into strings, numbers, nulls and arrays.
 */

export type RespValue = string | number | null | RespValue[];

export interface RedisTarget {
  host: string;
  port: number;
  username: string | null;
  password: string | null;
  label: string;
}

const DEFAULT_TIMEOUT_MS = 8_000;

/** Parses `redis://user:pass@host:port` into a target. Throws on a malformed URL. */
export function parseRedisUrl(rawUrl: string): RedisTarget {
  const url = new URL(rawUrl);
  if (url.protocol !== 'redis:') {
    throw new Error('not a redis:// URL');
  }
  return {
    host: url.hostname,
    port: url.port === '' ? 6379 : Number.parseInt(url.port, 10),
    username: url.username === '' ? null : decodeURIComponent(url.username),
    password: url.password === '' ? null : decodeURIComponent(url.password),
    label: url.hostname,
  };
}

function encodeCommand(args: readonly string[]): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`)];
  for (const arg of args) {
    const bytes = Buffer.from(arg, 'utf8');
    parts.push(Buffer.from(`$${bytes.length}\r\n`), bytes, Buffer.from('\r\n'));
  }
  return Buffer.concat(parts);
}

interface Parsed {
  value: RespValue;
  next: number;
}

/** Decodes one reply from `buffer` at `offset`; returns null when it is not complete yet. */
export function parseResp(buffer: Buffer, offset = 0): Parsed | null {
  const lineEnd = buffer.indexOf('\r\n', offset);
  if (lineEnd === -1) {
    return null;
  }
  const kind = String.fromCharCode(buffer.at(offset) ?? 0);
  const line = buffer.subarray(offset + 1, lineEnd).toString('utf8');
  const after = lineEnd + 2;
  if (kind === '+') {
    return { value: line, next: after };
  }
  if (kind === '-') {
    throw new Error(`redis: ${line}`);
  }
  if (kind === ':') {
    return { value: Number.parseInt(line, 10), next: after };
  }
  if (kind === '$') {
    const length = Number.parseInt(line, 10);
    if (length < 0) {
      return { value: null, next: after };
    }
    if (buffer.length < after + length + 2) {
      return null;
    }
    return {
      value: buffer.subarray(after, after + length).toString('utf8'),
      next: after + length + 2,
    };
  }
  if (kind === '*') {
    const count = Number.parseInt(line, 10);
    if (count < 0) {
      return { value: null, next: after };
    }
    const items: RespValue[] = [];
    let cursor = after;
    for (let index = 0; index < count; index += 1) {
      const item = parseResp(buffer, cursor);
      if (item === null) {
        return null;
      }
      items.push(item.value);
      cursor = item.next;
    }
    return { value: items, next: cursor };
  }
  throw new Error(`redis: unexpected reply type ${kind}`);
}

function ignoreError(): void {
  // A socket being torn down on purpose may still report an error; it is not actionable.
}

export class RedisConnection {
  private socket: net.Socket | null = null;
  private buffer: Buffer = Buffer.alloc(0);
  private waiter: { resolve: (v: RespValue) => void; reject: (e: Error) => void } | null = null;
  private failure: Error | null = null;

  constructor(
    private readonly target: RedisTarget,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ) {}

  async connect(): Promise<void> {
    const socket = net.createConnection({ host: this.target.host, port: this.target.port });
    this.socket = socket;
    socket.setTimeout(this.timeoutMs);
    socket.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.settle();
    });
    socket.on('error', (error: Error) => this.fail(error));
    socket.on('timeout', () => this.fail(new Error('redis socket timeout')));
    socket.on('close', () => this.fail(new Error('redis connection closed')));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    socket.setTimeout(0);
    if (this.target.password !== null) {
      const credentials =
        this.target.username === null
          ? [this.target.password]
          : [this.target.username, this.target.password];
      await this.command(['AUTH', ...credentials]);
    }
  }

  /** Sends one command and waits for its reply. Callers must not overlap calls. */
  command(args: readonly string[]): Promise<RespValue> {
    if (this.socket === null || this.failure !== null) {
      return Promise.reject(this.failure ?? new Error('redis connection is closed'));
    }
    // The idle timeout only runs while a reply is awaited: a pooled connection may sit idle between polls.
    this.socket.setTimeout(this.timeoutMs);
    const reply = new Promise<RespValue>((resolve, reject) => {
      this.waiter = {
        resolve: (value) => {
          this.socket?.setTimeout(0);
          resolve(value);
        },
        reject,
      };
    });
    this.socket.write(encodeCommand(args));
    return reply;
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

  private settle(): void {
    const waiting = this.waiter;
    if (waiting === null) {
      return;
    }
    try {
      const parsed = parseResp(this.buffer);
      if (parsed === null) {
        return;
      }
      this.buffer = this.buffer.subarray(parsed.next);
      this.waiter = null;
      waiting.resolve(parsed.value);
    } catch (error) {
      this.waiter = null;
      this.buffer = Buffer.alloc(0);
      waiting.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private fail(error: Error): void {
    this.failure ??= error;
    const waiting = this.waiter;
    this.waiter = null;
    waiting?.reject(this.failure);
    this.socket?.destroy();
  }
}
