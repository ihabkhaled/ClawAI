import { Injectable } from '@nestjs/common';

import {
  RUNTIME_PROTOCOL_DESCRIPTOR,
  RUNTIME_PROTOCOL_INCLUDE_START_FIELDS,
  RUNTIME_PROTOCOL_START_DESCRIPTOR,
} from '../constants/runtime-protocol.constants';
import type {
  RuntimeProtocolDescriptor,
  RuntimeProtocolStartDescriptor,
} from '../types/runtime-protocol.types';

@Injectable()
export class RuntimeProtocolService {
  getDescriptor(include?: unknown): RuntimeProtocolDescriptor | RuntimeProtocolStartDescriptor {
    return include === RUNTIME_PROTOCOL_INCLUDE_START_FIELDS
      ? RUNTIME_PROTOCOL_START_DESCRIPTOR
      : RUNTIME_PROTOCOL_DESCRIPTOR;
  }
}
