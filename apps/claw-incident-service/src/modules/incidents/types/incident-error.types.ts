import type { HttpStatus } from '@nestjs/common';

export type IncidentErrorDefinition = { status: HttpStatus; message: string };

/** The body of every refusal. */
export type IncidentErrorBody = {
  message: string;
  code: string;
  statusCode: number;
  retryAfterSeconds?: number;
};
