import { Injectable } from '@nestjs/common';

import { UserStatus } from '../../../common/enums';
import { UsersRepository } from '../repositories/users.repository';
import { resolveBanState } from '../service.utilities/ban-state.utility';

/**
 * Which accounts may no longer hold a credential another service issued (ADR-269): banned right
 * now, not ACTIVE, or gone. The same rules a sign-in and a refresh apply here.
 */
@Injectable()
export class AccountStandingService {
  constructor(private readonly usersRepository: UsersRepository) {}

  async findBlockedIds(ids: readonly string[]): Promise<string[]> {
    const asked = [...new Set(ids)];
    const now = new Date();
    const allowed = new Set(
      (await this.usersRepository.findStandingByIds(asked))
        .filter(
          (row) =>
            row.status === UserStatus.ACTIVE && resolveBanState(row, now).status !== 'ACTIVE',
        )
        .map((row) => row.id),
    );
    return asked.filter((id) => !allowed.has(id));
  }
}
