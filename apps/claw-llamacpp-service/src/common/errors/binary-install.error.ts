import { type BinaryInstallErrorCode } from '../enums/binary-install-error-code.enum';

export class BinaryInstallError extends Error {
  public readonly code: BinaryInstallErrorCode;

  constructor(message: string, code: BinaryInstallErrorCode) {
    super(message);
    this.name = 'BinaryInstallError';
    this.code = code;
  }
}
