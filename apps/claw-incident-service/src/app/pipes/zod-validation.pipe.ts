import { type ArgumentMetadata, Injectable, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

import { IncidentErrorCode } from '../../modules/incidents/enums/incident-error-code.enum';
import { incidentException } from '../../modules/incidents/utilities/incident-error.utility';

/** Refuses with one fixed body. Zod's own text is dropped: it can quote what the caller sent. */
@Injectable()
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown, _metadata: ArgumentMetadata): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw incidentException(IncidentErrorCode.REQUEST_INVALID);
    }
    return result.data;
  }
}
