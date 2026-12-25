// The single gate registry (ADR-202). EVERY job in .github/workflows/*.yml and
// every blocking step of the policy job is claimed by exactly one entry here,
// together with where the same rule is enforced on the developer machine and
// what repairs it automatically. tools/__tests__/gate-registry.test.mjs fails
// when a CI job has no entry, when an entry points at a file or a hook line
// that does not exist, or when an entry has neither an auto-fix nor a stated
// reason it needs a human. Adding a CI gate without a local story is therefore
// impossible, which is how local and CI are kept from drifting apart.
//
// Fields
//   id        stable name
//   what      what the gate checks
//   ci        [{ workflow, job, step? }] claimed CI jobs / steps (may be empty for hook-only gates)
//   advisory  true when the release does not depend on it (still must go green)
//   local     { point, via, invokes } where point is pre-commit | commit-msg | pre-push;
//             `via` is the file that calls `invokes` (a hook or a hook script);
//             or { point: 'ci-only', reason } for a gate that needs CI infrastructure
//   failable  can a normal commit/push produce a state that fails it?
//             'no' | 'yes-fixed-automatically' | 'yes-needs-judgment' | 'external-state'
//   autofix   { kind: 'auto' | 'scaffold' | 'none', how } — auto: the hook repairs and stages it;
//             scaffold: the hook creates the skeleton only; none: judgment (see `human`)
//   human     why a human/agent must decide (required unless kind is 'auto')

const CI = 'ci.yml';
const OS = 'ai-native-os.yml';

export const GATES = [
  {
    id: 'commit-quality',
    what: 'docs impact, QA evidence, generated files and workspace pins across the submitted range',
    ci: [{ workflow: CI, job: 'commit-quality' }],
    local: { point: 'commit-msg', via: '.husky/commit-msg', invokes: 'docs-impact.mjs' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human:
      'version metadata is derived, but changes to behavior need real documentation and evidence',
  },
  {
    id: 'pr-feedback',
    what: 'report failing jobs on the matching open pull request',
    ci: [{ workflow: 'pr-feedback.yml', job: 'comment' }],
    advisory: true,
    local: {
      point: 'ci-only',
      reason: 'requires the completed GitHub run and current PR revision',
    },
    failable: 'external-state',
    autofix: { kind: 'auto', how: 'update the workflow comment when the next run completes' },
  },
  {
    id: 'lint-staged-format-lint',
    what: 'Oxlint (--max-warnings 0) then Prettier on every staged file, strictly in sequence (one lint-staged glob)',
    ci: [{ workflow: CI, job: 'lint' }],
    local: { point: 'pre-commit', via: '.husky/pre-commit', invokes: 'lint-staged' },
    failable: 'yes-fixed-automatically',
    autofix: {
      kind: 'auto',
      how: 'oxlint --fix then prettier --write; results are re-staged by lint-staged',
    },
  },
  {
    id: 'dependency-no-downgrade',
    what: 'no package.json spec, action pin or directly locked dependency version goes down (rules/70)',
    ci: [
      { workflow: CI, job: 'dependency-direction', step: 'Dependencies and actions only move up' },
    ],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: 'downgradeProblem' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human:
      'keep the higher version; a real rollback (broken or compromised release) needs a reviewed, expiring waiver',
  },
  {
    id: 'lint-ratchet',
    what: 'the lint ratchet of every workspace the change touches: no error, no warning above the baseline',
    ci: [{ workflow: CI, job: 'lint', step: 'Lint (no error; no warning above the baseline)' }],
    local: {
      point: 'pre-push',
      via: 'tools/gates/pre-push.mjs',
      invokes: "['lint', {}]",
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a lint error is a code defect; `oxlint --fix` fixes the import-order and format ones',
  },
  {
    id: 'typecheck',
    what: 'tsc/tsgo typecheck of every workspace the change affects',
    ci: [{ workflow: CI, job: 'typecheck' }],
    local: {
      point: 'pre-commit',
      via: 'tools/gates/pre-commit.mjs',
      invokes: "runGate('typecheck'",
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a type error is a code defect; only the author can resolve it',
  },
  {
    id: 'unit-tests',
    what: 'Vitest/Jest of the changed workspaces (sharded, with coverage in CI)',
    ci: [
      { workflow: CI, job: 'test' },
      { workflow: CI, job: 'test-shard' },
    ],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: "['test'" },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a failing test is a defect or a stale expectation; deciding which is judgment',
  },
  {
    id: 'incident-adversarial-claims',
    what: 'every B4 case of the adversarial catalog is claimed by a real claw-incident-service test or listed as not covered with a reason',
    ci: [
      {
        workflow: CI,
        job: 'test',
        step: 'Adversarial intake cases are claimed (incident service only)',
      },
    ],
    local: {
      point: 'ci-only',
      reason:
        'only means something beside the full suite of the service; run it by hand with node tools/incident/adversarial-suite.mjs run',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a case without a test needs that test, or an honest reason why it is not covered',
  },
  {
    id: 'coverage-floor',
    what: 'merged shard coverage must meet the enforced floor of each workspace',
    ci: [{ workflow: CI, job: 'coverage-merge' }],
    local: {
      point: 'ci-only',
      reason:
        'needs every shard of the suite with coverage on; too slow for a hook, and the floor only rises',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human:
      'covering new code needs tests that assert behaviour; raising floors is done by raise-floors after a green CI run',
  },
  {
    id: 'changed-lines-coverage',
    what: 'lines changed in a pull request must be covered at the recorded percentage',
    ci: [{ workflow: CI, job: 'changed-lines-coverage' }],
    local: {
      point: 'ci-only',
      reason: 'pull-request-only comparison over merged lcov from all shards',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'the missing tests have to be written',
  },
  {
    id: 'runtime-v2-security-coverage',
    what: 'Runtime V2 security-critical files keep their coverage floor (chat-service)',
    ci: [{ workflow: CI, job: 'runtime-v2-coverage' }],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: "['test'" },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'needs tests',
  },
  {
    id: 'runtime-v2-redis',
    what: 'Runtime V2 Lua scripts execute against a real Redis 7',
    ci: [{ workflow: CI, job: 'runtime-v2-redis' }],
    local: { point: 'ci-only', reason: 'needs a Redis 7 service container' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a Lua/Redis behaviour defect',
  },
  {
    id: 'build',
    what: 'production build of the changed workspaces',
    ci: [{ workflow: CI, job: 'build' }],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: "['build'" },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a build break is a code defect',
  },
  {
    id: 'format-ratchet',
    what: 'no new or modified Prettier violation; legacy debt only shrinks',
    ci: [{ workflow: CI, job: 'policy', step: 'Formatting ratchet' }],
    advisory: true,
    local: { point: 'pre-commit', via: 'tools/gates/autosync.mjs', invokes: 'syncFormatBaseline' },
    failable: 'yes-fixed-automatically',
    autofix: {
      kind: 'auto',
      how: 'prettier --write on staged files; dead baseline entries pruned and staged',
    },
  },
  {
    id: 'coverage-thresholds-ratchet',
    what: 'declared coverage thresholds and floors never go down',
    ci: [{ workflow: CI, job: 'policy', step: 'Coverage thresholds only go up' }],
    advisory: true,
    local: { point: 'pre-commit', via: 'tools/gates/autosync.mjs', invokes: 'syncCoverageTable' },
    failable: 'yes-fixed-automatically',
    autofix: {
      kind: 'auto',
      how: 'thresholds.mjs sync records the declared values when a vitest config is staged',
    },
  },
  {
    id: 'lint-warning-baseline',
    what: 'the lint warning baseline only shrinks',
    ci: [{ workflow: CI, job: 'policy', step: 'Lint warning baseline only shrinks' }],
    advisory: true,
    local: { point: 'pre-commit', via: 'tools/gates/autosync.mjs', invokes: 'syncLintBaseline' },
    failable: 'yes-fixed-automatically',
    autofix: {
      kind: 'auto',
      how: 'entries for staged (proven clean) and deleted files are pruned and staged',
    },
  },
  {
    id: 'tunables-ratchet',
    what: 'a numeric constant named like a limit, timeout, TTL or quota is a registry setting, frozen in the tunables baseline, or carries an invariant note; the baseline only shrinks',
    ci: [{ workflow: CI, job: 'policy', step: 'Tunables ratchet' }],
    advisory: true,
    local: {
      point: 'pre-commit',
      via: 'tools/gates/pre-commit.mjs',
      invokes: 'checkStagedTunables',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human:
      'a new tunable number must become a registry setting (skills/convert-a-constant-to-a-setting.md) or state why it can never change; autosync only prunes baseline entries whose constant is gone',
  },
  {
    id: 'npm-audit',
    what: 'no unreviewed high/critical advisory in production dependencies',
    ci: [
      {
        workflow: CI,
        job: 'policy',
        step: 'Production dependency audit (high/critical, reviewed allowlist)',
      },
    ],
    advisory: true,
    local: { point: 'pre-commit', via: 'tools/gates/autosync.mjs', invokes: 'audit-fix.mjs' },
    failable: 'external-state',
    autofix: {
      kind: 'auto',
      how: 'audit-fix.mjs pins the patched release (overrides), regenerates and verifies the lockfile; pre-push commits it; the daily workflow does the same on main',
    },
    human:
      'only when NO patched release exists: a reviewer writes the allowlist entry (reason, reviewedBy, expiry)',
  },
  {
    id: 'actionlint',
    what: 'workflow YAML is valid (pinned actionlint release and checksum)',
    ci: [{ workflow: CI, job: 'policy', step: 'actionlint (pinned release, pinned checksum)' }],
    advisory: true,
    local: {
      point: 'pre-push',
      via: 'tools/affected/root-checks.mjs',
      invokes: 'tools/gates/workflow-lint.mjs',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human:
      'workflow logic errors need an author; version/checksum pins are maintained by Dependabot',
  },
  {
    id: 'secret-scan',
    what: 'gitleaks over the staged diff (local) and every commit the push adds (CI)',
    ci: [{ workflow: CI, job: 'secrets' }],
    local: {
      point: 'pre-commit',
      via: '.husky/pre-commit',
      invokes: 'tools/gates/secret-scan.mjs',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a secret must be rotated and removed by a person; it is never auto-redacted',
  },
  {
    id: 'pre-push-security',
    what: 'gitleaks over the commits being pushed, npm audit over every dependency (high/critical, reviewed allowlist) and workflow actions pinned to commit SHAs; never skipped by a receipt (rules/69)',
    ci: [],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: 'runPrePushSecurity' },
    failable: 'external-state',
    autofix: { kind: 'none', how: '' },
    human:
      'a leaked secret is rotated and removed by a person, an advisory is patched (npm run security:fix) or reviewed into the allowlist with an expiry; nothing is auto-redacted',
  },
  {
    id: 'osv-scan',
    what: 'OSV-Scanner over package-lock.json (pinned release, pinned checksum): known vulnerabilities from the OSV database, development tools included',
    ci: [{ workflow: CI, job: 'osv-scan' }],
    advisory: true,
    local: {
      point: 'ci-only',
      reason:
        'osv-scanner is a Go binary that developer machines do not carry; npm run security:check runs it when it is installed (OSV_SCANNER_BIN)',
    },
    failable: 'external-state',
    autofix: { kind: 'none', how: '' },
    human:
      'a new advisory needs a patched release (npm run security:fix for production) or a reviewed exception with an expiry',
  },
  {
    id: 'security-scan-weekly',
    what: 'weekly and on-demand whole-history gitleaks scan, npm audit over every dependency at moderate and above, and OSV-Scanner: what a push-triggered run cannot see',
    ci: [
      { workflow: 'security-scan.yml', job: 'gitleaks-history' },
      { workflow: 'security-scan.yml', job: 'dependencies' },
    ],
    local: {
      point: 'ci-only',
      reason:
        'the history and the advisory databases change without a commit; npm run security:check -- --history --level=moderate runs the same scans on demand',
    },
    failable: 'external-state',
    autofix: { kind: 'none', how: '' },
    human:
      'a finding is a security decision: rotate and remove a secret, patch or review an advisory (rules/69)',
  },
  {
    id: 'codeql',
    what: 'CodeQL javascript-typescript, fail on any finding not accepted in codeql-accepted.json',
    ci: [
      { workflow: CI, job: 'codeql' },
      { workflow: CI, job: 'codeql-partitions' },
    ],
    local: { point: 'ci-only', reason: 'needs the CodeQL engine and database' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a finding is a security decision (fix or reviewed acceptance)',
  },
  {
    id: 'image-scan',
    what: 'Dockerfile misconfiguration and image vulnerability scan',
    ci: [{ workflow: CI, job: 'image-scan' }],
    local: { point: 'ci-only', reason: 'needs Docker build and the scanner database' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'base-image or Dockerfile decisions',
  },
  {
    id: 'submodule-integrity',
    what: 'the recorded coding-agent submodule pointer exists on its remote',
    ci: [{ workflow: CI, job: 'submodule-integrity' }],
    local: {
      point: 'ci-only',
      reason: "needs the submodule remote; the push order (submodule first) is the author's",
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'push the submodule commit before the pointer',
  },
  {
    id: 'healing-sandbox',
    what: 'a hostile stand-in agent cannot leave the self-healing repair container',
    ci: [{ workflow: CI, job: 'healing-sandbox' }],
    local: { point: 'ci-only', reason: 'needs a Docker daemon and the Node base image' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'fix the container limits in tools/healing',
  },
  {
    id: 'ci-infrastructure',
    what: 'affected-matrix detection, install, shared-package build and the final CI success aggregator (no rule of its own)',
    ci: [
      { workflow: CI, job: 'changes' },
      { workflow: CI, job: 'setup' },
      { workflow: CI, job: 'ci-success' },
      { workflow: OS, job: 'changes' },
    ],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: 'computeAffected' },
    failable: 'no',
    autofix: {
      kind: 'auto',
      how: 'same affected computation locally; shared packages are rebuilt by the hooks',
    },
  },
  {
    id: 'knowledge-freshness',
    what: 'generated .ai layer, workspace AGENTS.md, count fragments and inventory snapshot equal a fresh generation',
    ci: [{ workflow: OS, job: 'knowledge-freshness' }],
    local: { point: 'pre-commit', via: 'tools/affected/index.mjs', invokes: 'build.mjs' },
    failable: 'yes-fixed-automatically',
    autofix: {
      kind: 'auto',
      how: 'pre-commit regenerates and stages every derived file incl. count-fragment docs; pre-push regenerates and commits the rest as chore(knowledge)',
    },
  },
  {
    id: 'knowledge-integrity',
    what: 'links, docs checks, no hook bypass, contradictions, docs:impact per commit, knowledge coverage',
    ci: [{ workflow: OS, job: 'knowledge-integrity' }],
    local: {
      point: 'commit-msg',
      via: '.husky/commit-msg',
      invokes: 'tools/knowledge/docs-impact.mjs',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human:
      'the Docs: trailer must truthfully say which doc changed (rule 63); counts and links are regenerated, prose is not',
  },
  {
    id: 'commitlint',
    what: 'conventional commit subject (type, scope, case, length)',
    ci: [],
    local: { point: 'commit-msg', via: '.husky/commit-msg', invokes: 'commitlint' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'the message describes the change; only its author can word it',
  },
  {
    id: 'qa-evidence',
    what: 'every feat/fix/perf product commit has a valid docs/qa-evidence record in the range',
    ci: [{ workflow: OS, job: 'qa-evidence' }],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: 'qaEvidenceProblem' },
    failable: 'yes-needs-judgment',
    autofix: {
      kind: 'scaffold',
      how: 'pre-push writes the unfilled skeleton and names the file; it never writes PASS (rule 60)',
    },
    human: 'the lanes must actually be walked; evidence is never fabricated',
  },
  {
    id: 'tooling-tests',
    what: 'node:test suites for audit, knowledge, affected and gates tooling',
    ci: [{ workflow: OS, job: 'tooling-tests' }],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: 'runRootChecks' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a failing tooling test is a defect',
  },
  {
    id: 'architecture-rules',
    what: 'architecture lint rule tests',
    ci: [{ workflow: OS, job: 'architecture-rules' }],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: 'runRootChecks' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a rule regression is a defect',
  },
  {
    id: 'deploy-rehearsal',
    what: 'end-to-end deploy script rehearsal when deploy paths change',
    ci: [{ workflow: OS, job: 'deploy-rehearsal' }],
    local: {
      point: 'ci-only',
      reason:
        'needs a Linux shell and takes minutes; runs via npm run knowledge:test:rehearsal on demand',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a deploy-script defect',
  },
  {
    id: 'ci-parity',
    what: "every workflow job with no dependency-install step runs its plain npm/node/npx steps in a clean git-archive export of the tree (no node_modules, CI=true), so a job that only works with a developer machine's dependencies fails before the push, not on GitHub",
    // No CI claim: this gate exists to catch what a workflow job without an install step would fail.
    ci: [],
    local: { point: 'pre-push', via: 'tools/gates/pre-push.mjs', invokes: 'ci-parity' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human:
      'the job needs its install step (uses ./.github/actions/prepare) or the script must stop importing a dependency; deciding which is a workflow edit',
  },
  {
    id: 'research-quality-benchmark',
    what: 'offline research benchmark: expected-source recall, citation checks, injection resistance and dedupe stay at their thresholds',
    ci: [{ workflow: 'research-quality-benchmark.yml', job: 'benchmark' }],
    advisory: true,
    local: {
      point: 'ci-only',
      reason:
        'path-filtered CI lane; on demand: npx vitest run --config tools/research-benchmark/vitest.config.mjs',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'a quality drop is a code defect; lowering a threshold is an owner decision',
  },
  {
    id: 'lighthouse',
    what: 'Lighthouse performance/accessibility/SEO budgets on the built frontend',
    ci: [
      { workflow: 'lighthouse.yml', job: 'build' },
      { workflow: 'lighthouse.yml', job: 'audit' },
      { workflow: 'lighthouse.yml', job: 'lighthouse' },
    ],
    advisory: true,
    local: { point: 'ci-only', reason: 'needs a browser against the built app' },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human: 'page weight/markup regressions need a design decision',
  },
  {
    id: 'dependency-remediation',
    what: 'scheduled production-advisory remediation so main never sits red on external state',
    ci: [{ workflow: 'dependency-remediation.yml', job: 'remediate' }],
    local: { point: 'pre-push', via: 'tools/gates/self-heal.mjs', invokes: 'audit-fix.mjs' },
    failable: 'external-state',
    autofix: { kind: 'auto', how: 'daily cron runs audit-fix.mjs and pushes a chore(deps) commit' },
  },
  {
    id: 'uptime-check',
    what: 'every 10 minutes from GitHub: the public health URL answers and the security watchdog says ok, so a dead server or a silenced watchdog still raises an alarm',
    ci: [
      { workflow: 'uptime-check.yml', job: 'health' },
      { workflow: 'uptime-check.yml', job: 'watchdog' },
    ],
    advisory: true,
    local: { point: 'ci-only', reason: 'it watches the live site, so no commit can run it' },
    failable: 'external-state',
    autofix: { kind: 'none', how: '' },
    human: 'the production site did not answer, or the security watchdog did not say ok',
  },
  {
    id: 'delivery-workflows',
    what: 'release, deploy, wiki publish and platform detection workflows: delivery, not gates (release depends only on ci-success)',
    ci: [
      { workflow: 'release.yml', job: 'release' },
      { workflow: 'release.yml', job: 'deploy' },
      { workflow: 'deploy-production.yml', job: 'first' },
      { workflow: 'deploy-production.yml', job: 'second' },
      { workflow: 'deploy-production.yml', job: 'verdict' },
      { workflow: 'deploy-attempt.yml', job: 'deploy' },
      { workflow: 'publish-wiki.yml', job: 'publish' },
      { workflow: 'claw-sh-gpu-detection.yml', job: 'detection-linux' },
      { workflow: 'claw-sh-gpu-detection.yml', job: 'detection-macos' },
    ],
    local: {
      point: 'ci-only',
      reason:
        'run after merge; the version, notes and wiki are derived by CI so nothing for a commit to forget',
    },
    failable: 'no',
    autofix: {
      kind: 'auto',
      how: 'version bump, release notes and wiki pages are generated in CI, never hand-maintained',
    },
  },
  {
    id: 'service-image-start',
    what: 'advisory: the production image of a changed service (nightly, of every service) starts against throwaway stores',
    ci: [
      { workflow: 'start-check.yml', job: 'select' },
      { workflow: 'start-check.yml', job: 'start' },
    ],
    advisory: true,
    local: {
      point: 'ci-only',
      reason:
        'an image build takes minutes and needs Docker; node tools/qa/start-service-image.mjs <service> runs the same check by hand (rules/44 section 7)',
    },
    failable: 'yes-needs-judgment',
    autofix: { kind: 'none', how: '' },
    human:
      'the start error in the log names a module, variable or migration that has to be repaired',
  },
];
