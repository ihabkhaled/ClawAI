import { type AddressInfo, createServer, type Socket } from 'node:net';

const REPLIES = { OK: 'stream: OK\0', FOUND: 'stream: Eicar-Test-Signature FOUND\0' };
const END_OF_STREAM = Buffer.alloc(4);

/** A clamd on a real socket. `foundIn` makes it find something in the scans that hold these bytes. */
export type FakeClamd = {
  port: number;
  scans: number;
  foundIn: string | null;
  /** Dies on the file: takes all of it and closes without a verdict. */
  isCrashing: boolean;
  close: () => Promise<void>;
};

export async function startFakeClamd(): Promise<FakeClamd> {
  const sockets = new Set<Socket>();
  const clamd: FakeClamd = {
    port: 0,
    scans: 0,
    foundIn: null,
    isCrashing: false,
    close: () => Promise.resolve(),
  };
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    let received = Buffer.alloc(0);
    socket.on('data', (data: Buffer) => {
      received = Buffer.concat([received, data]);
      if (received.subarray(-4).equals(END_OF_STREAM)) {
        clamd.scans += 1;
        if (clamd.isCrashing) {
          socket.destroy();
          return;
        }
        const { foundIn } = clamd;
        const isFound = foundIn !== null && received.includes(foundIn);
        socket.end(isFound ? REPLIES.FOUND : REPLIES.OK);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  clamd.port = (server.address() as AddressInfo).port;
  clamd.close = async () => {
    sockets.forEach((socket) => socket.destroy());
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return clamd;
}
