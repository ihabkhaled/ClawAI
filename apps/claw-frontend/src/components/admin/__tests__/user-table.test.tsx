import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UserTable } from '@/components/admin/user-table';
import { Permission, PlanLifecycleStatus, PresenceState } from '@/enums';
import type { AdminUser } from '@/types/audit.types';
import type { PlanView } from '@/types/plan.types';

vi.mock('@/hooks/admin/use-role-options', () => {
  // One object, as the query cache keeps one: a new role list per render refills the form forever.
  const options = { roles: [], isUnavailable: false, isLoading: false };
  return { useRoleOptions: () => options };
});

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    locale: 'en',
    dir: 'ltr',
  }),
}));

// The users PAGE is gated on ADMIN_USERS_MANAGE, but the two statistics
// endpoints are not. Each button therefore has to answer to its OWN endpoint's
// permission, so the gate is driven directly here rather than through the auth
// store.
const { mockCan } = vi.hoisted(() => ({ mockCan: vi.fn<(permission: Permission) => boolean>() }));

vi.mock('@/hooks/auth/use-permissions', () => ({
  usePermissions: () => ({
    isAdmin: false,
    isSuperAdmin: false,
    can: mockCan,
    canAny: () => false,
  }),
}));

beforeEach(() => {
  mockCan.mockReturnValue(false);
});

function makeUser(overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    id: 'u1',
    email: 'alice@example.com',
    username: 'alice',
    role: 'OPERATOR',
    roleId: null,
    status: 'ACTIVE',
    createdAt: '2026-05-01T00:00:00.000Z',
    activePlanId: null,
    isSuperAdmin: false,
    emailVerifiedAt: '2026-05-01T00:00:00.000Z',
    firstName: null,
    lastName: null,
    phone: null,
    registrationIp: null,
    registrationCountryCode: null,
    lastSeenAt: null,
    onlineClients: [],
    clientPresence: [],
    presence: PresenceState.OFFLINE,
    isBanned: false,
    banPermanent: false,
    bannedAt: null,
    bannedUntil: null,
    banReason: null,
    bannedByUserId: null,
    mustChangePassword: false,
    ...overrides,
  };
}

function makePlan(overrides: Partial<PlanView> = {}): PlanView {
  return {
    id: 'pl1',
    name: 'Pro',
    slug: 'pro',
    description: null,
    priceMonthly: null,
    priceYearly: null,
    currency: null,
    displayOrder: 1,
    isDefault: false,
    isPopular: false,
    isActive: true,
    isPublic: true,
    isTrial: false,
    trialDurationDays: null,
    lifecycleStatus: PlanLifecycleStatus.ACTIVE,
    replacementPlanId: null,
    retiredAt: null,
    dailyTokenQuota: 100000,
    weeklyTokenQuota: null,
    monthlyTokenQuota: null,
    monthlyProviderCostCeilingMicroUsd: null,
    paygCreditPercentBps: 3000,
    maxChatsPerDay: null,
    maxMessagesPerDay: null,
    maxWorkspaceConnections: null,
    maxContextPacks: null,
    maxMemoryItems: null,
    maxVideoSeconds: 60,
    maxInstalledPlugins: 5,
    maxUserMcpServers: 0,
    allowCompareMode: true,
    allowJudgeMode: true,
    allowResearchMode: false,
    allowCriticReview: false,
    allowWorkspaces: true,
    allowMemory: true,
    allowContextPacks: true,
    allowConsensusMode: true,
    allowEscalationChain: false,
    allowRepairLab: false,
    allowTaskDecomposer: true,
    allowBestOfN: true,
    allowVerifier: false,
    allowPipelineLab: false,
    allowCostEnsemble: false,
    allowRolePack: false,
    allowImageGeneration: false,
    allowHelperVision: false,
    allowTextToSpeech: false,
    allowPlugins: true,
    modelAccess: [],
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
    ...overrides,
  };
}

const ORDINARY_ACTOR = { id: 'admin-2', isSuperAdmin: false };
const SUPER_ADMIN_ACTOR = { id: 'super-1', isSuperAdmin: true };

const baseProps = {
  plans: [makePlan()],
  actor: ORDINARY_ACTOR,
  pendingId: null,
  onChangeRole: vi.fn(),
  onDeactivate: vi.fn(),
  onReactivate: vi.fn(),
  onActivate: vi.fn(),
  isActivatePending: false,
  onAssignPlan: vi.fn(),
  onUpdateUser: vi.fn(),
  onTemporaryPassword: vi.fn(),
  isRoleChangePending: false,
  isDeactivatePending: false,
  isReactivatePending: false,
  isAssignPlanPending: false,
  isUpdateUserPending: false,
  isTemporaryPasswordPending: false,
  security: {
    onBan: vi.fn().mockResolvedValue(true),
    onUnban: vi.fn(),
    onSetPassword: vi.fn().mockResolvedValue({}),
    isBanPending: false,
    isUnbanPending: false,
    isSetPasswordPending: false,
  },
};

// A Radix menu item is a div: it is disabled by attribute, not by the `disabled` property.
function expectDisabled(item: HTMLElement): void {
  expect(item).toHaveAttribute('aria-disabled', 'true');
}

function expectEnabled(item: HTMLElement): void {
  expect(item).not.toHaveAttribute('aria-disabled');
}

function moreTrigger(index = 0): HTMLElement {
  return screen.getAllByRole('button', { name: 'admin.userMoreActions' })[index] as HTMLElement;
}

async function openRowMenu(index = 0): Promise<HTMLElement> {
  await userEvent.click(moreTrigger(index));
  return screen.getByRole('menu');
}

async function chooseRowAction(name: string): Promise<void> {
  const menu = await openRowMenu();
  await userEvent.click(within(menu).getByRole('menuitem', { name }));
}

// UserTable now uses the responsive DataTable wrapper which mounts BOTH
// the mobile-card and desktop-table representations in the DOM (CSS
// toggles visibility). In jsdom CSS is not applied, so every element
// appears twice — tests therefore assert on `getAllByX` and verify
// presence rather than uniqueness.

describe('UserTable plan column', () => {
  it('renders the plan column header', () => {
    render(<UserTable users={[makeUser()]} {...baseProps} />);
    expect(screen.getAllByText('admin.planColumn').length).toBeGreaterThan(0);
  });

  it('shows the noPlan placeholder when the user has no active plan', () => {
    render(<UserTable users={[makeUser({ activePlanId: null })]} {...baseProps} />);
    expect(screen.getAllByText('admin.noPlan').length).toBeGreaterThan(0);
  });

  it('shows the current plan name when the user is assigned a plan', () => {
    render(<UserTable users={[makeUser({ activePlanId: 'pl1' })]} {...baseProps} />);
    expect(screen.getAllByText('Pro').length).toBeGreaterThan(0);
  });

  it('exposes the plan select trigger with an assign-plan aria-label', () => {
    render(<UserTable users={[makeUser()]} {...baseProps} />);
    expect(screen.getAllByRole('combobox', { name: 'admin.assignPlan' }).length).toBeGreaterThan(0);
  });

  it('opens the assign-plan dialog instead of assigning immediately when a plan is selected', async () => {
    const onAssignPlan = vi.fn();
    render(
      <UserTable users={[makeUser({ id: 'u1' })]} {...baseProps} onAssignPlan={onAssignPlan} />,
    );

    const [select] = screen.getAllByRole('combobox', { name: 'admin.assignPlan' });
    await userEvent.click(select as HTMLElement);
    await userEvent.click(screen.getAllByText('Pro')[0] as HTMLElement);

    expect(onAssignPlan).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('admin.assignPlanDialogTitle')).toBeInTheDocument();
  });

  it('fills the assign-plan dialog and confirms with all four arguments', async () => {
    const onAssignPlan = vi.fn();
    render(
      <UserTable users={[makeUser({ id: 'u1' })]} {...baseProps} onAssignPlan={onAssignPlan} />,
    );

    const [select] = screen.getAllByRole('combobox', { name: 'admin.assignPlan' });
    await userEvent.click(select as HTMLElement);
    await userEvent.click(screen.getAllByText('Pro')[0] as HTMLElement);

    const dialog = screen.getByRole('dialog');
    const duration = within(dialog).getByLabelText('admin.assignPlanDurationLabel');
    await userEvent.clear(duration);
    await userEvent.type(duration, '3');
    await userEvent.type(
      within(dialog).getByLabelText('admin.assignPlanReasonLabel'),
      'Support gesture',
    );

    await userEvent.click(within(dialog).getByText('admin.assignPlanConfirm'));

    expect(onAssignPlan).toHaveBeenCalledWith('u1', 'pl1', 3, 'Support gesture', 'months');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('disables the plan select for the row that is pending assignment', () => {
    render(
      <UserTable
        users={[makeUser({ id: 'u1' })]}
        {...baseProps}
        pendingId="u1"
        isAssignPlanPending
      />,
    );
    const selects = screen.getAllByRole('combobox', { name: 'admin.assignPlan' });
    expect(selects.length).toBeGreaterThan(0);
    for (const select of selects) {
      expect(select).toBeDisabled();
    }
  });

  it('does not disable the plan select for a different pending row', () => {
    render(
      <UserTable
        users={[makeUser({ id: 'u1' })]}
        {...baseProps}
        pendingId="other"
        isAssignPlanPending
      />,
    );
    const selects = screen.getAllByRole('combobox', { name: 'admin.assignPlan' });
    expect(selects.length).toBeGreaterThan(0);
    for (const select of selects) {
      expect(select).not.toBeDisabled();
    }
  });
});

describe('UserTable lifecycle actions', () => {
  it('edits name and username through the dialog and saves once', async () => {
    const onUpdateUser = vi.fn();
    render(<UserTable users={[makeUser()]} {...baseProps} onUpdateUser={onUpdateUser} />);

    await chooseRowAction('admin.editUser');
    await screen.findByRole('dialog');

    const username = screen.getByLabelText('admin.editUserUsername');
    await userEvent.clear(username);
    await userEvent.type(username, 'renamed');
    await userEvent.type(screen.getByLabelText('admin.editUserFirstName'), 'Ada');
    await userEvent.type(screen.getByLabelText('admin.editUserLastName'), 'Lovelace');

    await userEvent.click(screen.getByRole('button', { name: 'admin.editUserSave' }));

    expect(onUpdateUser).toHaveBeenCalledWith('u1', {
      username: 'renamed',
      firstName: 'Ada',
      lastName: 'Lovelace',
    });
  });

  it('offers Deactivate for an active user', async () => {
    render(<UserTable users={[makeUser({ status: 'ACTIVE' })]} {...baseProps} />);
    const menu = await openRowMenu();
    expect(within(menu).getByRole('menuitem', { name: 'admin.deactivate' })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: 'admin.reactivate' })).toBeNull();
  });

  // The regression this column was rewritten for: a suspended account used to
  // render a permanently disabled Deactivate button, leaving no way back from
  // the admin page at all.
  it('offers Reactivate for a suspended user instead of a dead Deactivate action', async () => {
    render(<UserTable users={[makeUser({ status: 'SUSPENDED' })]} {...baseProps} />);
    const menu = await openRowMenu();
    expectEnabled(within(menu).getByRole('menuitem', { name: 'admin.reactivate' }));
    expect(within(menu).queryByRole('menuitem', { name: 'admin.deactivate' })).toBeNull();
  });

  // A pending account has never been suspended, so "reactivate" would be the
  // wrong verb for it — approving a signup is a different decision.
  it('offers Activate and Deactivate, never Reactivate, for a pending user', async () => {
    const onActivate = vi.fn();
    render(
      <UserTable
        users={[makeUser({ status: 'PENDING' })]}
        {...baseProps}
        onActivate={onActivate}
      />,
    );
    const menu = await openRowMenu();
    expect(within(menu).getByRole('menuitem', { name: 'admin.deactivate' })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: 'admin.reactivate' })).toBeNull();
    await userEvent.click(
      within(menu).getByRole('menuitem', { name: 'admin.activatePendingUser' }),
    );
    expect(onActivate).toHaveBeenCalledWith('u1');
  });

  it('calls onReactivate with the user id', async () => {
    const onReactivate = vi.fn();
    render(
      <UserTable
        users={[makeUser({ id: 'u9', status: 'SUSPENDED' })]}
        {...baseProps}
        onReactivate={onReactivate}
      />,
    );

    await chooseRowAction('admin.reactivate');

    expect(onReactivate).toHaveBeenCalledWith('u9');
  });

  it('calls onDeactivate with the user id', async () => {
    const onDeactivate = vi.fn();
    render(
      <UserTable
        users={[makeUser({ id: 'u9', status: 'ACTIVE' })]}
        {...baseProps}
        onDeactivate={onDeactivate}
      />,
    );

    await chooseRowAction('admin.deactivate');

    expect(onDeactivate).toHaveBeenCalledWith('u9');
  });

  it('disables Reactivate while a reactivation is in flight', async () => {
    render(
      <UserTable users={[makeUser({ status: 'SUSPENDED' })]} {...baseProps} isReactivatePending />,
    );
    const menu = await openRowMenu();
    expectDisabled(within(menu).getByRole('menuitem', { name: 'admin.reactivate' }));
  });
});

describe('UserTable row layout', () => {
  it('keeps two controls in the row and every other action behind More', async () => {
    mockCan.mockReturnValue(true);
    render(<UserTable users={[makeUser()]} {...baseProps} />);

    expect(screen.getAllByRole('button', { name: 'admin.viewUserDetails' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'admin.userMoreActions' })).toHaveLength(2);
    for (const name of ['admin.editUser', 'admin.banAction', 'admin.deactivate']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }

    const menu = await openRowMenu();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      'admin.userUsageAction',
      'admin.userSubscriptionAction',
      'admin.editUser',
      'admin.issueTemporaryPassword',
      'admin.banAction',
      'admin.deactivate',
    ]);
  });

  it('opens from the keyboard and gives focus back to the trigger on Escape', async () => {
    render(<UserTable users={[makeUser()]} {...baseProps} />);
    const trigger = moreTrigger();
    trigger.focus();

    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('gives focus back to the More trigger when a dialog it opened is closed', async () => {
    render(<UserTable users={[makeUser()]} {...baseProps} />);
    const trigger = moreTrigger();
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    screen.getByRole('menuitem', { name: 'admin.editUser' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(document.body.style.pointerEvents).not.toBe('none');
  });
});

describe('UserTable temporary password action', () => {
  it('lets a long action label wrap inside the menu instead of clipping it', async () => {
    render(<UserTable users={[makeUser()]} {...baseProps} />);

    const menu = await openRowMenu();

    expect(
      within(menu).getByRole('menuitem', { name: 'admin.issueTemporaryPassword' }),
    ).toHaveClass('whitespace-normal');
  });

  it('renders the honest temporary-password label', async () => {
    render(<UserTable users={[makeUser()]} {...baseProps} />);

    const menu = await openRowMenu();

    expect(
      within(menu).getByRole('menuitem', { name: 'admin.issueTemporaryPassword' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('settings.changePassword')).toBeNull();
  });

  it('leaves other rows enabled while one user is pending', async () => {
    render(
      <UserTable
        users={[makeUser({ id: 'u1' }), makeUser({ id: 'u2' })]}
        {...baseProps}
        pendingId="u1"
        isTemporaryPasswordPending
      />,
    );

    // Cards for both rows come first, then the table rows.
    const pending = await openRowMenu(0);
    expectDisabled(within(pending).getByRole('menuitem', { name: 'admin.issueTemporaryPassword' }));
    await userEvent.keyboard('{Escape}');
    const other = await openRowMenu(1);
    expectEnabled(within(other).getByRole('menuitem', { name: 'admin.issueTemporaryPassword' }));
  });

  it('requires confirmation before issuing the temporary password', async () => {
    const onTemporaryPassword = vi.fn();
    render(
      <UserTable
        users={[makeUser({ id: 'u7' })]}
        {...baseProps}
        onTemporaryPassword={onTemporaryPassword}
      />,
    );

    await chooseRowAction('admin.issueTemporaryPassword');
    expect(onTemporaryPassword).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('admin.issueTemporaryPasswordConfirmTitle'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('admin.issueTemporaryPasswordConfirmBody')).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'admin.issueTemporaryPassword' }),
    );

    expect(onTemporaryPassword).toHaveBeenCalledWith('u7');
  });

  it('locks every control on the super admin row for another administrator', async () => {
    render(<UserTable users={[makeUser({ id: 'super-1', isSuperAdmin: true })]} {...baseProps} />);

    const menu = await openRowMenu();

    for (const name of ['admin.editUser', 'admin.issueTemporaryPassword', 'admin.banAction']) {
      expectDisabled(within(menu).getByRole('menuitem', { name }));
    }
    expectDisabled(within(menu).getByRole('menuitem', { name: 'admin.deactivate' }));
  });

  it('lets the super admin open their own row for editing, while rotation stays locked', async () => {
    render(
      <UserTable
        users={[makeUser({ id: 'super-1', isSuperAdmin: true })]}
        {...baseProps}
        actor={SUPER_ADMIN_ACTOR}
      />,
    );

    const menu = await openRowMenu();

    expectEnabled(within(menu).getByRole('menuitem', { name: 'admin.editUser' }));
    expectDisabled(within(menu).getByRole('menuitem', { name: 'admin.issueTemporaryPassword' }));
  });
});

// Regression guard for the trap the model-costs page hit first: gating a
// control on the parent page's permission ships a button that 403s on every
// click. `usage-statistics` enforces ADMIN_USAGE_VIEW and both billing reads
// enforce ADMIN_PLANS_MANAGE — neither is the page's ADMIN_USERS_MANAGE.
describe('UserTable per-row statistics actions', () => {
  const usage = { name: 'admin.userUsageAction' };
  const subscription = { name: 'admin.userSubscriptionAction' };

  it('hides both actions from an administrator holding neither permission', async () => {
    render(<UserTable users={[makeUser()]} {...baseProps} />);
    const menu = await openRowMenu();

    expect(within(menu).queryByRole('menuitem', usage)).toBeNull();
    expect(within(menu).queryByRole('menuitem', subscription)).toBeNull();
  });

  it('hides both actions from a user-manager who holds only ADMIN_USERS_MANAGE', async () => {
    mockCan.mockImplementation((permission) => permission === Permission.ADMIN_USERS_MANAGE);
    render(<UserTable users={[makeUser()]} {...baseProps} />);
    const menu = await openRowMenu();

    expect(within(menu).queryByRole('menuitem', usage)).toBeNull();
    expect(within(menu).queryByRole('menuitem', subscription)).toBeNull();
  });

  it('shows only the usage action for ADMIN_USAGE_VIEW alone', async () => {
    mockCan.mockImplementation((permission) => permission === Permission.ADMIN_USAGE_VIEW);
    render(<UserTable users={[makeUser()]} {...baseProps} />);
    const menu = await openRowMenu();

    expect(within(menu).getByRole('menuitem', usage)).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', subscription)).toBeNull();
  });

  it('shows only the subscription action for ADMIN_PLANS_MANAGE alone', async () => {
    mockCan.mockImplementation((permission) => permission === Permission.ADMIN_PLANS_MANAGE);
    render(<UserTable users={[makeUser()]} {...baseProps} />);
    const menu = await openRowMenu();

    expect(within(menu).getByRole('menuitem', subscription)).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', usage)).toBeNull();
  });

  it('shows both actions when the actor holds both permissions', async () => {
    mockCan.mockReturnValue(true);
    render(<UserTable users={[makeUser()]} {...baseProps} />);
    const menu = await openRowMenu();

    expect(within(menu).getByRole('menuitem', usage)).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', subscription)).toBeInTheDocument();
  });

  // The super-administrator row locks editing and rotation, but reading what an
  // account spent is not a mutation of it.
  it('keeps the statistics actions available on a row whose mutations are locked', async () => {
    mockCan.mockReturnValue(true);
    render(<UserTable users={[makeUser({ id: 'super-1', isSuperAdmin: true })]} {...baseProps} />);
    const menu = await openRowMenu();

    expectEnabled(within(menu).getByRole('menuitem', usage));
    expectDisabled(within(menu).getByRole('menuitem', { name: 'admin.editUser' }));
  });
});

describe('UserTable role badge', () => {
  it('keeps a long role name on one line, cut with an ellipsis and named in full', () => {
    const role = 'A very long custom role name that goes on and on';
    render(<UserTable users={[makeUser({ role: role as AdminUser['role'] })]} {...baseProps} />);
    const [label] = screen.getAllByText(role);
    expect(label).toHaveClass('truncate-fixed', 'max-w-48');
    expect(label).toHaveAttribute('title', role);
  });
});
