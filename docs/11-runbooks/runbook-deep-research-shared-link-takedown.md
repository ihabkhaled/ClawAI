# Runbook: a reported Deep research link

For a report that someone complains about at `/shares/deep-research#<token>` (ADR-355). There is no button: an
administrator with `RESEARCH_PROVIDERS_MANAGE` calls the API.

## Take one link down

1. Take the token: everything **after `#`** in the reported link, 43 characters. Sending the whole link finds nothing.
2. Call, with your own admin access token:

   ```bash
   curl -sS -X POST https://claw-ai.co/api/v1/research/deep/admin/shares/takedown \
     -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
     -d '{"token":"<token>"}'
   ```

3. Read the answer:
   - `{"removed":true,"blocked":true}`: the link is dead and the job cannot be shared again.
   - `{"removed":false,"blocked":false}`: no live link has this token. The owner may have stopped or replaced it. If you
     know the job id, use `DELETE /api/v1/research/deep/admin/jobs/<jobId>/share` instead.
4. Open the reported link: it must say it is not available.

Both calls write an audit event (`share_takedown`) and a row in `research_job_share_blocks`.

## The same content comes back

A block covers one job only. The owner can paste the same text into another report and share that. Suspend or ban the
account: all its links are removed.

## Many links at once

Turn `research.deepShare.enabled` off in the admin settings. Every link stops at once; turning it on brings back the
links that still exist (blocked and removed ones stay gone).

## Undo a mistaken block

There is no unblock route. On the server:

```bash
docker exec -i claw-pg-research psql -U claw -d claw_research \
  -c "DELETE FROM research_job_share_blocks WHERE \"jobId\" = '<jobId>';"
```

The old link does not come back. The owner makes a new one. Note who asked and why in the incident record: the database
change is not audited.

To find the job id of a block you just made:

```bash
docker exec -i claw-pg-research psql -U claw -d claw_research \
  -c 'SELECT "jobId", "blockedBy", "createdAt" FROM research_job_share_blocks ORDER BY "createdAt" DESC LIMIT 5;'
```
