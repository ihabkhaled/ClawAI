import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';

import { parseRedisUrl, parseResp, RedisConnection } from '../resp-client';

describe('parseRedisUrl', () => {
  it('reads host, port and decoded credentials', () => {
    expect(parseRedisUrl('redis://monitor:p%40ss@claw-redis:6380')).toEqual({
      host: 'claw-redis',
      port: 6380,
      username: 'monitor',
      password: 'p@ss',
      label: 'claw-redis',
    });
  });

  it('defaults the port and leaves absent credentials null', () => {
    const target = parseRedisUrl('redis://cache');
    expect(target.port).toBe(6379);
    expect(target.username).toBeNull();
    expect(target.password).toBeNull();
  });

  it('refuses another protocol', () => {
    expect(() => parseRedisUrl('http://cache')).toThrow('not a redis:// URL');
  });
});

describe('parseResp', () => {
  const parse = (text: string) => parseResp(Buffer.from(text));

  it('decodes simple strings, integers, bulk strings and null bulks', () => {
    expect(parse('+OK\r\n')).toEqual({ value: 'OK', next: 5 });
    expect(parse(':42\r\n')?.value).toBe(42);
    expect(parse('$5\r\nhello\r\n')?.value).toBe('hello');
    expect(parse('$-1\r\n')?.value).toBeNull();
    expect(parse('*-1\r\n')?.value).toBeNull();
  });

  it('decodes nested arrays', () => {
    expect(parse('*2\r\n$1\r\na\r\n*1\r\n:7\r\n')?.value).toEqual(['a', [7]]);
  });

  it('returns null while a reply is incomplete', () => {
    expect(parse('+OK')).toBeNull();
    expect(parse('$5\r\nhel')).toBeNull();
    expect(parse('*2\r\n$1\r\na\r\n')).toBeNull();
  });

  it('throws on an error reply and an unknown type', () => {
    expect(() => parse('-NOPERM no\r\n')).toThrow('redis: NOPERM no');
    expect(() => parse('?x\r\n')).toThrow('unexpected reply type');
  });
});

describe('RedisConnection', () => {
  const servers: net.Server[] = [];
  const connections: RedisConnection[] = [];

  afterEach(() => {
    for (const connection of connections.splice(0)) connection.close();
    for (const server of servers.splice(0)) server.close();
  });

  async function listen(onData: (socket: net.Socket, data: string) => void): Promise<number> {
    const server = net.createServer((socket) => {
      socket.on('data', (chunk) => onData(socket, chunk.toString('utf8')));
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as net.AddressInfo).port;
  }

  function open(port: number, password: string | null, timeoutMs?: number): RedisConnection {
    const connection = new RedisConnection(
      {
        host: '127.0.0.1',
        port,
        username: password === null ? null : 'monitor',
        password,
        label: 'x',
      },
      timeoutMs,
    );
    connections.push(connection);
    return connection;
  }

  it('authenticates, runs a command and decodes the reply', async () => {
    const seen: string[] = [];
    const port = await listen((socket, data) => {
      seen.push(data);
      socket.write(data.includes('AUTH') ? '+OK\r\n' : '$4\r\nPONG\r\n');
    });
    const connection = open(port, 'secret-value');
    await connection.connect();
    expect(await connection.command(['PING'])).toBe('PONG');
    expect(seen[0]).toContain('AUTH');
    expect(seen[0]).toContain('monitor');
  });

  it('rejects a command when the server answers with an error', async () => {
    const port = await listen((socket) => socket.write('-ERR denied\r\n'));
    const connection = open(port, null);
    await connection.connect();
    await expect(connection.command(['INFO'])).rejects.toThrow('redis: ERR denied');
  });

  it('rejects the waiting command when the server closes the connection', async () => {
    const port = await listen((socket) => socket.destroy());
    const connection = open(port, null);
    await connection.connect();
    await expect(connection.command(['INFO'])).rejects.toThrow('redis connection closed');
    await expect(connection.command(['INFO'])).rejects.toThrow('redis connection closed');
  });

  it('times out when no reply arrives', async () => {
    const port = await listen(() => {});
    const connection = open(port, null, 50);
    await connection.connect();
    await expect(connection.command(['INFO'])).rejects.toThrow('redis socket timeout');
  });

  it('rejects after close and fails to connect to a dead port', async () => {
    const port = await listen(() => {});
    const connection = open(port, null);
    await connection.connect();
    connection.close();
    await expect(connection.command(['PING'])).rejects.toThrow('redis connection is closed');
    await expect(open(1, null).connect()).rejects.toThrow();
  });
});
