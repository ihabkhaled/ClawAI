/** The last attack requests that reached a service: the only ones that could make it call out. */

export interface AttackRequest {
  atMs: number;
  address: string;
  method: string;
  /** Already redacted and capped. */
  path: string;
}

const MAX_REMEMBERED = 50;

export class RecentAttacks {
  private readonly attacks: AttackRequest[] = [];

  note(attack: AttackRequest): void {
    this.attacks.push(attack);
    if (this.attacks.length > MAX_REMEMBERED) this.attacks.shift();
  }

  /** The newest attack in the `windowMs` before `nowMs`, or null. */
  latestWithin(nowMs: number, windowMs: number): AttackRequest | null {
    for (let index = this.attacks.length - 1; index >= 0; index -= 1) {
      const attack = this.attacks.at(index);
      if (attack && attack.atMs <= nowMs && nowMs - attack.atMs <= windowMs) return attack;
    }
    return null;
  }
}

/** The one memory the log watcher fills and the network watcher reads. */
export const sharedRecentAttacks = new RecentAttacks();
