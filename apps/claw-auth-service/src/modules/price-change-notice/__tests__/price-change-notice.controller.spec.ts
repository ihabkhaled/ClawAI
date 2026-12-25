import { Permission } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { PERMISSIONS_KEY } from '../../../app/decorators/permissions.decorator';
import { ROLES_KEY } from '../../../app/decorators/roles.decorator';
import { UserRole } from '../../../common/enums';
import { PriceChangeNoticeController } from '../controllers/price-change-notice.controller';

describe('the admin price change status', () => {
  it('answers zero recipients as a normal answer', async () => {
    const answer = { enabled: false, mailConfigured: false, daysBeforeEnd: 14, recipients: 0 };
    const service = { status: vi.fn().mockResolvedValue(answer) };

    await expect(new PriceChangeNoticeController(service as never).status()).resolves.toEqual(
      answer,
    );
    expect(service.status).toHaveBeenCalledWith(expect.any(Date));
  });

  it('is for an admin who may manage plans', () => {
    expect(Reflect.getMetadata(ROLES_KEY, PriceChangeNoticeController)).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, PriceChangeNoticeController)).toEqual([
      Permission.ADMIN_PLANS_MANAGE,
    ]);
  });
});
