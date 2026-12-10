// The benchmark is offline by construction: search and fetch are served from the
// corpus. These two traps make any real connection fail loudly instead.
import 'reflect-metadata';
import net from 'node:net';
import { Logger } from '@nestjs/common';

const refuse = () => {
  throw new Error('research benchmark: a network call was attempted');
};

globalThis.fetch = refuse;
net.Socket.prototype.connect = refuse;
Logger.overrideLogger(false);
