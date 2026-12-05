/** A refusal with an HTTP status and a stable machine-readable code, same shape every other
 *  service's exception filter answers with (`{ message, errorCode }`). */
export class HttpError extends Error {
  readonly statusCode: number;
  readonly errorCode: string;

  constructor(statusCode: number, errorCode: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}
