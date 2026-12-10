/** A line is cut here: nginx and sshd lines are far shorter, and one without a newline must not grow forever. */
export const MAX_LINE_CHARS = 64 * 1024;

/**
 * Turns pieces of text into lines. A line longer than `MAX_LINE_CHARS` is handed on once, cut, and the
 * rest of it is dropped. Empty lines are skipped.
 */
export class LineSplitter {
  private carry = '';
  private cut = false;

  push(text: string, onLine: (line: string) => void): void {
    let from = 0;
    let newline = text.indexOf('\n');
    while (newline !== -1) {
      this.append(text.slice(from, newline), onLine);
      this.flush(onLine);
      from = newline + 1;
      newline = text.indexOf('\n', from);
    }
    this.append(text.slice(from), onLine);
  }

  /** Hands on whatever is waiting for its newline: for a file nobody will write to again. */
  flush(onLine: (line: string) => void): void {
    const line = this.carry.replace(/\r$/, '');
    this.reset();
    if (line.length > 0) onLine(line);
  }

  reset(): void {
    this.carry = '';
    this.cut = false;
  }

  private append(part: string, onLine: (line: string) => void): void {
    if (this.cut) return;
    const room = MAX_LINE_CHARS - this.carry.length;
    if (part.length <= room) {
      this.carry += part;
      return;
    }
    onLine(this.carry + part.slice(0, room));
    this.carry = '';
    this.cut = true;
  }
}
