// A throw-away LOCAL test user: made by the local admin, deleted by itself at the
// end (DELETE /users/me, the product's own account deletion, which propagates to
// chat and research). Its password lives only in this process's memory.
import crypto from 'node:crypto';

/** Pro's 500,000 tokens a day end after about a dozen researched answers. */
export const EVAL_PLAN_SLUG = 'unlimited';

/**
 * `client` is ../../client.mjs. Admin credentials come from QA_LAB_EMAIL /
 * QA_LAB_PASSWORD (the local development admin); they are never printed.
 */
export async function provisionEvalUser(
  client,
  { planSlug = EVAL_PLAN_SLUG, tag = 'research-eval' } = {},
) {
  await client.login();
  const suffix = `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
  const account = {
    email: `qa-${tag}-${suffix}@claw.local`,
    username: `qa${tag}${suffix}`.replace(/[^a-z0-9]/gi, '').slice(-28),
    password: `Qa1!${crypto.randomBytes(18).toString('base64url')}`,
    firstName: 'QA',
    lastName: 'Throwaway',
  };
  const created = await client.api('POST', '/users', account, { retries: 0 });
  if (!created.ok) throw new Error(`test user not created: ${created.status}`);
  const id = created.body.id;
  const session = { ...account, id };
  try {
    const plans = await client.api('GET', '/admin/plans?limit=50');
    const list = plans.body?.data ?? plans.body;
    const plan = Array.isArray(list) ? list.find((p) => p.slug === planSlug) : undefined;
    if (!plan) throw new Error(`plan ${planSlug} not found`);
    const assigned = await client.api(
      'POST',
      `/admin/plans/users/${id}/assign`,
      { planId: plan.id, durationMonths: 1, grantReason: 'throw-away local research eval user' },
      { retries: 0 },
    );
    if (!assigned.ok) throw new Error(`plan not assigned: ${assigned.status}`);
    await client.loginAs(account.email, account.password);
    // An admin-made account must change its password before anything else answers it (ADR-265).
    const password = `Qa2!${crypto.randomBytes(18).toString('base64url')}`;
    const changed = await client.api(
      'PATCH',
      '/users/me/password',
      { currentPassword: account.password, newPassword: password },
      { retries: 0 },
    );
    if (!changed.ok) throw new Error(`password not changed: ${changed.status}`);
    session.password = password;
    await client.loginAs(account.email, password);
  } catch (error) {
    await client.loginAs(process.env.QA_LAB_EMAIL, process.env.QA_LAB_PASSWORD);
    await client.api('DELETE', `/users/${id}`, undefined, { retries: 0 });
    throw error;
  }
  return session;
}

export async function deleteEvalUser(client, session) {
  await client.loginAs(session.email, session.password);
  const removed = await client.api(
    'DELETE',
    '/users/me',
    { currentPassword: session.password },
    { retries: 0 },
  );
  return { ok: removed.ok, status: removed.status };
}

/** Runs `work` with a throw-away user and always deletes it, Ctrl+C included. */
export async function withEvalUser(client, options, work) {
  const session = await provisionEvalUser(client, options);
  console.log(`throw-away user ${session.id} created`);
  let cleaned = null;
  const cleanup = () => {
    cleaned ??= deleteEvalUser(client, session).then(
      (r) => {
        console.log(
          r.ok
            ? `throw-away user ${session.id} deleted`
            : `WARNING: user ${session.id} NOT deleted (${r.status}); delete it in the local admin`,
        );
        return r;
      },
      (error) => {
        console.error(`WARNING: user ${session.id} NOT deleted: ${error.message}`);
        return { ok: false };
      },
    );
    return cleaned;
  };
  const interrupted = () => {
    void cleanup().finally(() => process.exit(130));
  };
  process.once('SIGINT', interrupted);
  try {
    return await work(session);
  } finally {
    await cleanup();
    process.removeListener('SIGINT', interrupted);
  }
}
