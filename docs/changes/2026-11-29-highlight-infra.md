# Highlight Studio gets its own boxed-in worker, and deploys update every container

**Deploys (ready now).** One image can now run as several containers. The deploy script used to update
only the first container built from a folder, so a second container from the same folder would have kept
running old code without anyone noticing. Now every container built from a changed folder is updated, the
shared image is built only once, and a mismatched setup is refused before anything is built. Five new
tests cover it; all five fail on the old script and pass on the new one, and the full deploy rehearsal
(132 checks, run in a Linux container) still passes.

**Highlight Studio (ships with the Highlight Studio code).** In production the heavy video work (download,
scan, render) runs in its own container, `highlight-worker`, made from the same image as `live-service`.
It gets 2 CPUs, 3 GB of memory and no swap, at most 256 processes, no special permissions and no port. It
holds no platform secret (2026-11-30): not the token that opens every internal route, no provider key, no
login-signing or encryption key, no Redis or RabbitMQ password, and not the database owner's password. It asks
live-service, over a narrow gateway with its own token, to do anything that needs a key or moves money, and it
connects to the database as a role that can touch only its own work. It also has its own network boundary
(2026-11-30): it can reach only live-service, a small database relay and a small internet proxy, two new
containers of the same image. It cannot reach the other databases or services, the host, cloud metadata or the
internet directly; what a taken-over worker could still do is listed in the runbook.
Before the deploy, create the new `HIGHLIGHT_WORKER_TOKEN` on the server (runbook, deploy step 2).
Only `live-service` runs database migrations. Development keeps one container that does everything.
The worker reports it is alive by touching a file every 10 seconds, starting only once its database role
works and live-service accepts its token, so a wrong setup fails the deploy instead of looking healthy.

The live images now include the Noto fonts, so burned-in captions show correctly in all 13 languages, and
the image build stops if ffmpeg lacks anything Highlight Studio needs. The production image grew from
2.05 GB to 2.28 GB (+230 MB). The web server now routes `/api/v1/highlights/`, streams job progress and
clip video (with seeking), never caches clips, and never writes a clip's private link into its logs.
`claw.sh reset:credentials` now also removes the two Highlight Studio file volumes, because the database
that owns those files is wiped by the same command.

**Found on the way.** The font cache in the image looked out of date to the service user, so every ffmpeg
run re-read all fonts; it is now valid. In development, after you edit a service, the OLD process can keep
answering with the old code (the new one dies with "address in use"). Every dev start script already hands
over correctly; the cause is the `dev` script in each service's `package.json`, which needs `exec` before
`node dist/main.js`. That one-word change is proven in a throwaway container and written up in the
hot-reload guide, but `package.json` files are changed by the lead, so it is not applied yet. Until it is,
restart the container after an edit before testing.
