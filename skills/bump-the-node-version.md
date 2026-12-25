# Skill: bump the Node.js version

Use for a Node.js security release, a red weekly `node` check, or any request to update Node.
Rule: [rules/80](../rules/80-the-node-version-lives-in-one-place.md).

## Steps

1. Read the release notes on nodejs.org and pick the exact version.
2. Check that both images exist on Docker Hub: `node:<version>-bookworm-slim` and `node:<version>-alpine`.
3. Run `npm run node:bump -- <version>`. It writes `.nvmrc`, `docker/node-runtime.yml` and, if
   needed, the Node lines of the Dockerfiles.
4. A security release that moves a floor: also edit `FLOORS` in `tools/security/node-runtime-floor.mjs`, run
   `npm run node:sync`, and copy the printed `engines` range into the root `package.json` and the root entry of
   `package-lock.json`. Update the floors in `tools/__tests__/node-runtime-floor.test.mjs` and in the
   [runbook](../docs/11-runbooks/runbook-node-runtime-floor.md), section 3.
5. Run `npm run node:check`.
6. Commit and push. CI builds and scans every production image (`image-scan`); a failed build or a fixable
   HIGH/CRITICAL finding in any one of them stops the release. Fix it in that Dockerfile. The deploy then rebuilds
   every service.
7. After the deploy, check what really runs: [runbook, section 1](../docs/11-runbooks/runbook-node-runtime-floor.md).

## Traps

- Never edit `docker/node-runtime.yml` or write a version in a Dockerfile.
- CI does not build the `Dockerfile.dev` images; the `-alpine` tag of step 2 is checked by hand only.
- A new major also needs a floor entry, and the whole CI run is the proof that it works.
- Firecrawl's two images are not ours; a bump does not change them (runbook section 4).
