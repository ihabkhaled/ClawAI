import type { IncomingHttpHeaders } from 'node:http';

export type SeenRequest = {
  machine: string;
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
};
