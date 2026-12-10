import type { OutboxEntry, SendOutboxPort } from '../../notify.types';

export class FakeSendOutbox implements SendOutboxPort {
  entries: OutboxEntry[] = [];
  readonly sentAlerts: string[] = [];
  down = false;

  async add(entry: OutboxEntry): Promise<void> {
    if (this.down) throw new Error('mongo down');
    this.entries.push(entry);
  }

  async takeDue(now: Date): Promise<OutboxEntry | null> {
    const index = this.entries.findIndex((entry) => entry.nextAttemptAt <= now);
    return index < 0 ? null : (this.entries.splice(index, 1)[0] ?? null);
  }

  async markAlertSent(alertId: string): Promise<void> {
    this.sentAlerts.push(alertId);
  }
}
