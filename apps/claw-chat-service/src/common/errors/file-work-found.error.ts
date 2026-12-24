/** Ends a look at a turn at the moment it would start file work. Never leaves `FileTurnManager`. */
export class FileWorkFoundError extends Error {
  constructor() {
    super('The turn is file work');
    this.name = 'FileWorkFoundError';
  }
}
