# Standalone repo: published

The standalone, public GitHub repo for this service now exists:
**https://github.com/ihabkhaled/clawai-security-watchdog** (public, `main` branch, Apache-2.0,
private vulnerability reporting enabled).

As of 2026-12-05 it holds only the public-facing docs (`README.md`, `INSTALL.md`, `LICENSE`,
`CONTRIBUTING.md`) pushed from this directory — the owner approved creating it and making it
public now, ahead of the code migration ("prepare everything to be a standalone service later,
but create the repo and make it ready now").

## What's in this directory vs. what's live on GitHub

This directory (`apps/claw-security-watchdog/standalone-repo-scaffold/`) remains the staging copy
for that repo's docs. Edit here, then push to keep the public repo in sync — do not edit the
GitHub repo directly without mirroring the change back here, or the two will drift.

## Still pending (the code migration itself)

- The actual service code (`apps/claw-security-watchdog/src/**`) still lives only in this
  monorepo. It is NOT yet copied/exported to the public repo.
- A decided, documented sync process: either a script/subtree export from this monorepo into the
  public repo, or the public repo becomes the source of truth and this monorepo vendors it back
  in. Not decided yet.
- Until the code lands there, the public repo's README/INSTALL describe the _intended_ standalone
  setup, explicitly marked as not yet true of that repository's current contents.

## Do not duplicate the repo-creation step

`gh repo create` for this service has already been run. Do not run it again — it will fail (the
repo exists) or, if pointed at a different name, create a confusing duplicate. If the repo needs
different settings (visibility, license, name), edit the existing one
(`gh repo edit ihabkhaled/clawai-security-watchdog`) rather than creating a second one.
