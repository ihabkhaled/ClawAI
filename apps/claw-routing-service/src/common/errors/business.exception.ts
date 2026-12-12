import { HttpException, HttpStatus } from '@nestjs/common';

export class BusinessException extends HttpException {
  public readonly code: string;

  /**
   * `details` carries server-owned figures a client may need next to the code (the bounds of a refused
   * registry-setting write); the global filter copies only the fields it knows, never the whole object.
   */
  constructor(
    message: string,
    code: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    details?: Record<string, unknown>,
  ) {
    super(
      details === undefined
        ? { message, code, statusCode: status }
        : { message, code, statusCode: status, details },
      status,
    );
    this.code = code;
  }
}

export class EntityNotFoundException extends BusinessException {
  constructor(entity: string, id: string) {
    super(`${entity} with id '${id}' not found`, 'ENTITY_NOT_FOUND', HttpStatus.NOT_FOUND);
  }
}

export class DuplicateEntityException extends BusinessException {
  constructor(entity: string, field: string) {
    super(`${entity} with this ${field} already exists`, 'DUPLICATE_ENTITY', HttpStatus.CONFLICT);
  }
}
