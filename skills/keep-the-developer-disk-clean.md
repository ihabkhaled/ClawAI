# Keep the developer disk clean

Use when the owner's disk is full, before and after a heavy agent batch, or when Docker Desktop grew. Rule:
[rules/81](../rules/81-the-developer-disk-is-kept-clean.md).

1. Measure: `npm run disk:check` (deletes nothing).
2. Clean what is regenerable: `npm run disk:clean`.
3. Agent containers are reaped by step 2 and on each push (`tools/dev/container-reap.mjs`). It never removes a copy
   itself. Look inside: `docker exec <name> du -xh -d2 /`. Before removing a copy, check
   `git status --porcelain` and `git log --branches --not --remotes` in it; removing only its `node_modules` is
   always safe.
4. Ask the owner about unused volumes and images, one by one, with sizes.
5. Compare the Docker disk file with what is used inside: `wsl -d docker-desktop df -h /mnt/docker-desktop-disk`.
   The difference comes back only through `scripts/ops/docker-compact.ps1` (administrator, Docker stopped).

Traps: `git status` in a copy rewrites `.git/index`, so ignore `.git` when judging whether a copy is idle; a
`node_modules` in a temp copy can be a junction into the real repository, so never delete through a link; a restart
of the push container needs `docker start claw-linux-push`.
