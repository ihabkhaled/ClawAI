import { UserRole } from '../../../../common/enums';
import { changeRoleSchema } from '../change-role.dto';
import { createUserSchema } from '../create-user.dto';
import { updateUserSchema } from '../update-user.dto';

const account = {
  email: 'a@example.com',
  username: 'abc',
  password: ['Aa1', '!aaaaa'].join(''),
};

describe('role selection in requests', () => {
  it('takes a built-in role or a role id on a role change, as exactly that', () => {
    expect(changeRoleSchema.parse({ role: UserRole.USER })).toEqual({ role: UserRole.USER });
    expect(changeRoleSchema.parse({ roleId: 'role-writer' })).toEqual({ roleId: 'role-writer' });
  });

  it.each([
    {},
    { role: UserRole.USER, roleId: 'r' },
    { role: 'OWNER' },
    { roleId: '' },
    { roleId: '   ' },
    { roleId: 'x'.repeat(65) },
    { roleId: ['a'] },
    { roleId: 'a\nforged log line' },
    { roleId: "' OR 1=1 --" },
  ])('refuses a role change body %j', (body) => {
    expect(changeRoleSchema.safeParse(body).success).toBe(false);
  });

  it('takes a role id on create and update, and refuses both at once', () => {
    expect(createUserSchema.parse({ ...account, roleId: 'r' })).toMatchObject({ roleId: 'r' });
    expect(createUserSchema.parse(account).role).toBeUndefined();
    expect(updateUserSchema.parse({ roleId: 'r' })).toEqual({ roleId: 'r' });
    expect(
      createUserSchema.safeParse({ ...account, role: UserRole.USER, roleId: 'r' }).success,
    ).toBe(false);
    expect(updateUserSchema.safeParse({ role: UserRole.USER, roleId: 'r' }).success).toBe(false);
  });

  it('drops a client-sent isSuperAdmin on every user write', () => {
    expect(createUserSchema.parse({ ...account, isSuperAdmin: true })).not.toHaveProperty(
      'isSuperAdmin',
    );
    expect(updateUserSchema.parse({ isSuperAdmin: true })).not.toHaveProperty('isSuperAdmin');
  });
});
