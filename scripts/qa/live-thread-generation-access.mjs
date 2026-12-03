#!/usr/bin/env node
// Live proof (ADR-242): Thread creation can be switched off by plan or role, and nothing else is.
// Local dev stack only. It makes its own plan, role and `qa-threadaccess-` user, inserts its own
// draft rows, never calls a paid model, and removes everything it made.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-thread-generation-access.mjs
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const stamp = Date.now().toString(36);
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const sql = (query, container = 'claw-pg-threads') =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'sh',
      '-c',
      'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v ON_ERROR_STOP=1',
    ],
    { input: query },
  )
    .toString()
    .trim();
const call = async (method, path, token, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const brief = (answer) =>
  `${answer.status}${answer.data?.code ? ` ${answer.data.code}` : ''}${
    answer.data?.featureState ? ` ${answer.data.featureState}` : ''
  }`;
const expectCode = (name, answer, status, fields) =>
  check(
    name,
    answer.status === status &&
      Object.entries(fields).every(([key, value]) => answer.data?.[key] === value),
    brief(answer),
  );
const expectOk = (name, answer) =>
  check(name, answer.status >= 200 && answer.status < 300, brief(answer));
const signIn = async (email, password) => {
  const answer = await call('POST', '/auth/login', null, { email, password });
  const token = answer.data?.tokens?.accessToken;
  if (!token) throw new Error(`login failed ${answer.status} ${answer.data?.code ?? ''}`);
  return { token, id: String(answer.data.user.id) };
};
const must = (label, answer) => {
  if (answer.status >= 300) {
    throw new Error(`${label}: ${answer.status} ${JSON.stringify(answer.data).slice(0, 300)}`);
  }
  return answer.data;
};

const admin = await signIn(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
const email = `qa-threadaccess-${stamp}@example.com`;
const initialPassword = `Qa1!${randomBytes(18).toString('base64url')}`;
const password = `Qa1!${randomBytes(18).toString('base64url')}`;
const publicationId = `qathreadaccesspub${stamp}`;
const jobId = `qathreadaccessjob${stamp}`;
let planId = '';
let userId = '';
let roleId = '';
let chatThreadId = '';
let userToken = '';

const setPlan = async (state, allowance) =>
  must(
    'plan update',
    await call('PATCH', `/admin/plans/${planId}`, admin.token, {
      featureAccess: { THREAD_GENERATION: state },
      ...(allowance === undefined ? {} : { maxThreadGenerationsPerMonth: allowance }),
    }),
  );

try {
  planId = must(
    'plan create',
    await call('POST', '/admin/plans', admin.token, {
      name: `QA Thread access ${stamp}`,
      slug: `qa-threadaccess-${stamp}`,
      isPublic: false,
      dailyTokenQuota: 100000,
      weeklyTokenQuota: 100000,
      monthlyTokenQuota: 100000,
      allowResearchMode: true,
      allowJudgeMode: true,
      allowCriticReview: true,
      featureAccess: { THREAD_GENERATION: 'ENABLED' },
      maxThreadGenerationsPerMonth: 0,
    }),
  ).id;
  must(
    'model access',
    await call('PUT', `/admin/plans/${planId}/model-access`, admin.token, {
      models: [],
      modelAccessMode: 'ALLOW_COST_CLASSES',
      allowedCostClasses: ['FREE', 'CHEAP', 'STANDARD', 'PREMIUM', 'ULTRA'],
    }),
  );
  userId = must(
    'user create',
    await call('POST', '/users', admin.token, {
      email,
      username: `qa-threadaccess-${stamp}`,
      password: initialPassword,
      role: 'USER',
    }),
  ).id;
  // An admin-made account must change its password before anything else answers it (ADR-265).
  must(
    'password change',
    await call('PATCH', '/users/me/password', (await signIn(email, initialPassword)).token, {
      currentPassword: initialPassword,
      newPassword: password,
    }),
  );
  must(
    'plan assign',
    await call('POST', `/admin/plans/users/${userId}/assign`, admin.token, {
      planId,
      durationDays: 1,
      grantReason: 'local QA of Thread generation access',
    }),
  );
  ({ token: userToken } = await signIn(email, password));

  // 1. Allowed: the gate lets the caller through.
  const team = await call('GET', '/thread-publications/recommended-team', userToken);
  expectOk('allowed: recommended team answers', team);

  const chat = await call('POST', '/chat-threads', userToken, { title: 'QA thread access' });
  chatThreadId = chat.data?.id ?? '';
  const startGeneration = () => {
    const seat = (id, picked) => ({
      id,
      provider: picked.provider,
      model: picked.model,
      maxOutputTokens: 1024,
      fallbacks: [],
    });
    const picks = team.data.team;
    return call('POST', '/thread-publications/generations', userToken, {
      capMicroUsd: 500000,
      sourceThreadId: chatThreadId,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID(),
      publicIntentVersion: 'threads-public-v1',
      contentLocale: 'en',
      topic: 'How the cost of home solar panels changed over the last ten years',
      publicationType: 'article',
      authors: [0, 1, 2].map((index) =>
        seat(`author-${index + 1}`, picks.authors[index % picks.authors.length]),
      ),
      judge: seat('judge', picks.judge),
      critic: seat('critic', picks.critic),
    });
  };
  const noPublication = (label) =>
    check(
      `${label}: no publication row`,
      sql(`select count(*) from thread_publications where owner_id='${userId}';`) === '0',
    );
  // Every start below is refused before a job is queued, so no model is ever called.
  const canStart = Boolean(team.data?.team && chatThreadId);
  const whyNot = chatThreadId
    ? 'the local catalog offers no usable team'
    : `chat-service did not create a thread (${chat.status})`;

  // 2. A plan made through the admin API has no research, Judge or Critic rule (there is no editor
  // for them). They no longer limit a Thread (ADR-242), so none is added here: what refuses below is
  // the Thread allowance alone.
  check(
    'the plan has no research, Judge or Critic rule',
    sql(
      `select count(*) from plan_feature_rules where plan_id='${planId}' and feature in ('RESEARCH_MODE','JUDGE_MODE','CRITIC_REVIEW');`,
      'claw-pg-auth',
    ) === '0',
  );

  // 3a. auth-service itself, asked from inside the threads container so the service token stays
  // there: its refusal is the body both HTTP hops forward.
  const reserve = `fetch(process.env.AUTH_SERVICE_URL+'/api/v1/internal/threads/budgets/reserve',{method:'POST',headers:{Authorization:'Service '+process.env.INTER_SERVICE_AUTH_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({userId:'${userId}',requestId:'qa-${stamp}-budget',capMicroUsd:500000})}).then(async r=>console.log(JSON.stringify({status:r.status,data:await r.json()})))`;
  const budget = JSON.parse(
    execFileSync('docker', ['exec', 'claw-threads-service', 'node', '-e', reserve])
      .toString()
      .trim(),
  );
  check(
    'monthly allowance 0: auth-service names the Thread allowance with its numbers',
    budget.status === 403 &&
      budget.data.code === 'THREAD_ALLOWANCE_UNAVAILABLE' &&
      budget.data.feature === 'THREAD_GENERATION' &&
      budget.data.reason === 'FEATURE_DISABLED' &&
      budget.data.limit === 0,
    `${budget.status} ${budget.data.code} ${budget.data.feature} ${budget.data.reason} ${budget.data.limit}`,
  );

  // 3b. The same refusal end to end: auth, then thread-generation-service, then threads-service.
  if (canStart) {
    expectCode(
      'monthly allowance 0: honest allowance refusal through both services',
      await startGeneration(),
      403,
      {
        code: 'THREAD_GENERATION_ALLOWANCE_UNAVAILABLE',
        feature: 'THREAD_GENERATION',
        limit: 0,
      },
    );
    noPublication('monthly allowance 0');
  } else {
    console.log(`SKIPPED  monthly allowance 0 end to end: ${whyNot}`);
  }

  // Rows the owner already has: a draft with a never-reviewed blocked revision and a suggestion.
  const content = JSON.stringify({
    markdown: '# QA appeal\n\nDonate to IBAN GB82WEST12345698765432 today.',
    citations: [{ evidenceId: 'qa1', url: 'https://example.com/a' }],
  });
  sql(
    `insert into thread_publications (id, owner_id, slug, status, generation_job_id, updated_at) values ('${publicationId}','${userId}','${publicationId}','DRAFT','${jobId}', now());`,
  );
  sql(
    `insert into thread_publication_revisions (id, publication_id, revision, title, content, content_hash, review_status, safety_status, safety_reasons, index_eligible) values ('${publicationId}r1','${publicationId}',1,'QA appeal','${content}'::jsonb,'qa-${stamp}','STALE','REVIEW_REQUIRED','["POSSIBLE_PII"]'::jsonb,false);`,
  );
  sql(
    `insert into thread_publication_change_requests (id, publication_id, requester_id, suggestion, updated_at) values ('${publicationId}cr','${publicationId}','${admin.id}','QA suggestion', now());`,
  );
  const untouched = () =>
    sql(
      `select (select count(*) from thread_publication_revisions where publication_id='${publicationId}') || '/' || (select count(*) from thread_format_passes where publication_id='${publicationId}') || '/' || (select safety_consents::text from thread_publications where id='${publicationId}') || '/' || (select status from thread_publication_change_requests where id='${publicationId}cr') || '/' || (select generation_job_id from thread_publications where id='${publicationId}');`,
    );
  const before = untouched();
  const edit = {
    markdown: '# Edited\n\nA new paragraph.',
    citations: [{ evidenceId: 'qa1', url: 'https://example.com/a' }],
    capMicroUsd: 500000,
    idempotencyKey: randomUUID(),
    correlationId: randomUUID(),
  };
  const gated = {
    'recommended team': ['GET', '/thread-publications/recommended-team'],
    retry: [
      'POST',
      `/thread-publications/${publicationId}/retry-generation`,
      { idempotencyKey: randomUUID() },
    ],
    'edit revision': ['POST', `/thread-publications/${publicationId}/revisions`, edit],
    'AI accept of a suggestion': [
      'POST',
      `/thread-publications/${publicationId}/change-requests/${publicationId}cr`,
      { status: 'ACCEPTED', revision: { ...edit, idempotencyKey: randomUUID() } },
    ],
    'safety consent on a never-reviewed draft': [
      'POST',
      `/thread-publications/${publicationId}/safety-resolution`,
      {
        action: 'CONSENT',
        acknowledged: true,
        capMicroUsd: 500000,
        idempotencyKey: randomUUID(),
        correlationId: randomUUID(),
      },
    ],
    'format preview': [
      'POST',
      `/thread-publications/${publicationId}/format-preview`,
      { idempotencyKey: randomUUID(), correlationId: randomUUID() },
    ],
  };
  const expectAllGated = async (label, fields) => {
    for (const [name, [method, path, body]] of Object.entries(gated)) {
      expectCode(
        `${label}: ${name} refused`,
        await call(method, path, userToken, body),
        403,
        fields,
      );
    }
    check(`${label}: nothing was written`, untouched() === before, untouched());
  };

  // 4. Plan LOCKED (right after a cached team answer), then HIDDEN.
  await setPlan('LOCKED', null);
  await expectAllGated('plan LOCKED', {
    code: 'FEATURE_NOT_IN_PLAN',
    featureState: 'LOCKED',
    reason: 'PLAN_LOCKED',
  });

  // 5. Public reading, signed out and as the locked user.
  const slug = sql(
    `select slug from thread_publications where status='PUBLISHED' and owner_id <> '${userId}' order by published_at desc limit 1;`,
  );
  const publicPaths = [
    '/thread-publications/public/board',
    '/thread-publications/public/board/suggest?q=th',
    '/thread-publications/public/discover?locale=en',
    '/thread-publications/public/sitemap?scope=all',
    ...(slug
      ? ['', '/comments', '/reactions', '/viewer', '/change-requests/credits'].map(
          (tail) => `/thread-publications/public/${slug}${tail}`,
        )
      : []),
  ];
  for (const path of publicPaths) {
    expectOk(`public signed out ${path}`, await call('GET', path, null));
    expectOk(`public as locked user ${path}`, await call('GET', path, userToken));
  }

  // 6. Community interaction as the locked user.
  if (slug) {
    const root = `/thread-publications/public/${slug}`;
    const comment = await call('POST', `${root}/comments`, userToken, {
      content: 'QA comment while Thread creation is locked.',
    });
    expectOk('community: comment', comment);
    if (comment.data?.id) {
      const reaction = `${root}/comments/${comment.data.id}/reaction`;
      expectOk(
        'community: comment reaction',
        await call('PUT', reaction, userToken, { value: 'LIKE' }),
      );
      expectOk('community: remove comment reaction', await call('DELETE', reaction, userToken));
    }
    expectOk(
      'community: Thread reaction',
      await call('POST', `${root}/reactions`, userToken, { value: 'LIKE' }),
    );
    expectOk(
      'community: remove Thread reaction',
      await call('DELETE', `${root}/reactions`, userToken),
    );
    expectOk(
      'community: suggest a change',
      await call('POST', `${root}/change-requests`, userToken, { suggestion: 'QA suggestion' }),
    );
    expectOk(
      'community: report',
      await call('POST', `${root}/reports`, userToken, { reason: 'OTHER' }),
    );
    expectOk('community: reader view', await call('POST', `${root}/reader-view`, userToken));
    expectOk('community: signed-out view', await call('POST', `${root}/view`, null));
  } else {
    console.log('SKIPPED  community: the local stack has no published Thread');
  }
  expectOk(
    'community: signed-in Board',
    await call('GET', '/thread-publications/board', userToken),
  );
  expectOk(
    'community: my suggestions',
    await call('GET', '/thread-publications/change-requests/mine', userToken),
  );

  await setPlan('HIDDEN');
  await expectAllGated('plan HIDDEN', {
    code: 'FEATURE_NOT_IN_PLAN',
    featureState: 'HIDDEN',
    reason: 'PLAN_HIDDEN',
  });

  // 7. Role without the permission, on a plan that enables the feature.
  await setPlan('ENABLED');
  roleId = must(
    'role create',
    await call('POST', '/admin/roles', admin.token, {
      slug: `QA_THREADACCESS_${stamp.toUpperCase()}`,
      name: `QA Thread access ${stamp}`,
      permissions: ['CHAT_USE'],
    }),
  ).id;
  must('role assign', await call('PATCH', `/users/${userId}/role`, admin.token, { roleId }));
  ({ token: userToken } = await signIn(email, password));
  await expectAllGated('role denied', {
    code: 'FEATURE_NOT_PERMITTED',
    featureState: 'HIDDEN',
    reason: 'ROLE',
  });

  // 8. Owner management with creation off.
  const own = `/thread-publications/${publicationId}`;
  expectOk('owner: mine', await call('GET', '/thread-publications/mine', userToken));
  expectOk('owner: mine page', await call('GET', '/thread-publications/mine/page', userToken));
  expectOk('owner: export', await call('GET', `${own}/export?format=json`, userToken));
  expectOk('owner: suggestions list', await call('GET', `${own}/change-requests`, userToken));
  expectOk(
    'owner: decline a suggestion',
    await call('POST', `${own}/change-requests/${publicationId}cr`, userToken, {
      status: 'REJECTED',
    }),
  );
  const revisionState = await call(
    'GET',
    `${own}/revisions/${publicationId}r1/revalidation-state`,
    userToken,
  );
  expectOk('owner: revision review state', revisionState);
  expectOk('owner: delete the draft', await call('DELETE', own, userToken));

  // 9. Administrators are always allowed.
  expectOk(
    'administrator: recommended team',
    await call('GET', '/thread-publications/recommended-team', admin.token),
  );
} finally {
  if (userId) {
    sql(
      `delete from thread_publication_comment_reactions where user_id='${userId}'; delete from thread_publication_comments where author_id='${userId}'; delete from thread_publication_change_requests where requester_id='${userId}'; delete from thread_publication_reactions where user_id='${userId}'; delete from thread_publication_reports where reporter_id='${userId}'; delete from thread_publications where owner_id='${userId}';`,
    );
    if (chatThreadId) await call('DELETE', `/chat-threads/${chatThreadId}`, userToken);
    // A role that still has an account cannot be deleted, and a deleted account keeps its role.
    if (roleId) await call('PATCH', `/users/${userId}/role`, admin.token, { role: 'USER' });
    console.log('cleanup user', (await call('DELETE', `/users/${userId}`, admin.token)).status);
  }
  if (roleId) {
    console.log(
      'cleanup role',
      (await call('DELETE', `/admin/roles/${roleId}`, admin.token)).status,
    );
  }
  if (planId) {
    console.log(
      'cleanup plan',
      (await call('DELETE', `/admin/plans/${planId}`, admin.token)).status,
    );
  }
}

console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
