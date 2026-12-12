import { type ArgumentMetadata, BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * The same 400 body every service's own `ZodValidationPipe` writes: `{ message: 'Validation failed', errors }`
 * with every broken rule grouped by field, so the frontend's `ApiClientError` reads it unchanged.
 */
export class TunableSettingsZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodType) {}

  transform(value: unknown, _metadata: ArgumentMetadata): unknown {
    const result = this.schema.safeParse(value);
    if (result.success) {
      return result.data;
    }
    const grouped = new Map<string, string[]>();
    for (const issue of result.error.issues) {
      const field = issue.path.join('.') || '<root>';
      grouped.set(field, [...(grouped.get(field) ?? []), issue.message]);
    }
    throw new BadRequestException({
      message: 'Validation failed',
      errors: Object.fromEntries(grouped),
    });
  }
}
