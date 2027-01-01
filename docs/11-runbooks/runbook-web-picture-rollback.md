# Runbook: file-service goes back past picture cards

**When:** file-service is put back to an image from before picture cards
([ADR-359](../13-adr/adr-359-picture-cards-are-our-own-checked-copies.md)), and `chat.answerPictures.enabled` was on for a
while. If the switch was never on, there is nothing to do.

This SQL file is only for a database that Prisma 8 has not signed. Do not run it on a signed one
([Prisma 8 runbook](runbook-prisma-8-migration.md#going-back)).

**What you see:** file queries fail with `Value 'WEB_PICTURE' not found in enum 'FilePurpose'`. The deployer prints
`THE OLDER IMAGE CANNOT READ the rows` with the file's name. It never runs the file.

**What to do:** turn `chat.answerPictures.enabled` off, then, once the older container is up (`<newer commit>` is the
release you left):

```bash
git show <newer commit>:scripts/rollback/20261231040100_restore_web_picture_purpose.sql \
  | docker exec -i claw-pg-files psql -U claw -d claw_files -1 -v ON_ERROR_STOP=1
```

Use the names in the production `.env` if they differ. It is one transaction and safe to run twice; no restart.

**What it does:** the kept pictures show as `IMAGE_MASK`, a hidden purpose the older image knows, and still expire. The next
release puts the purpose back by itself (migration `20261231040100_restore_web_picture_purpose`).
