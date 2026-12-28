# Watchdog detector catalog

This document explains every kind of alert the security watchdog can show, in plain words. It is for the operator who receives an alert and has to decide what to do.

It is generated from `apps/claw-security-watchdog/src/catalog/detector-catalog.ts`, so do not edit it by hand. To regenerate it, run `UPDATE_CATALOG_DOC=1 npx vitest run src/catalog` in `apps/claw-security-watchdog`.

The numbers below are the default thresholds. Most can be changed by configuration.

## Incidents

Signs of a break-in, or of a hostile action that worked.

### `account-sign-in-after-failures`

**A sign-in to an account worked after many failures**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: An account had 10 or more failed sign-ins within 15 minutes and then one succeeded. A guessed password looks exactly like this.
- Common false alarms: The owner who remembered the password after several tries.
- What to check: Compare the address that succeeded with the ones that failed. Ask the owner whether it was them.
- When to act: When the owner did not do it. Sign the account out everywhere and have the password changed.

### `secret-leaked`

**A key or token showed up where it should not**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: Text shaped like one of our keys or tokens was found in a log file or in a public web page. The alert says which kind and where, never the value. It is critical when it is provably ours or sits in something only our own programs write; in a request line anyone can type such text, so it is only a warning.
- Common false alarms: A visitor or a scanner sending made-up key-shaped text in a request. An example key in a published help page.
- What to check: Open the place named in the alert on the server and see whether the key is a real one that works.
- When to act: Always when it is marked confirmed. Replace the key, then remove the code that wrote it out.

### `egress-after-attack`

**A service contacted a new host right after an attack**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: A service that should not reach the internet connected to an address it never reached before, within 10 minutes of an attack request that got through to a service. A successful break-in often calls home like this.
- Common false alarms: A new outside dependency added by a deploy while a scanner happened to be running.
- What to check: Find out who owns the address, what the service logged at that moment, and what the attack request asked for.
- When to act: Unless you know why the service must reach that host: cut its network access, keep its logs and replace its keys.

### `attack-served`

**An attack request was answered with content**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: A request tried to read files outside the website (path traversal or a system file), and the server answered with content (a 2xx status). Treat it as an incident until you know what was sent back.
- Common false alarms: A page that answers every unknown address with the same normal page can return a success status without giving anything away.
- What to check: Look at the status and the number of bytes returned. Repeat the request against a test copy, never the live site, and see whether the content is a real file.
- When to act: Always. If a real file came back, block the address, fix the route and replace any password or key that was in the file.

### `success-after-attack`

**A sensitive request worked right after an attack**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: An address that attacked in the last 15 minutes (attack text in the path or confirmed, a scanner path, a path sweep or an unusual request) then got a success answer on an admin route, a data export or the sign-in route. A sign-in after attack text is reported as credential-attack-succeeded instead.
- Common false alarms: Many people behind one shared address, one of them scanning. A broken page that asks for many missing files.
- What to check: Find which account made the successful request, and what else that address did. Ask the owner whether it was them.
- When to act: When nobody on your team did it. Sign the account out everywhere, change its password and block the address.

### `probe-succeeded`

**A request for a secret file was served**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: Someone asked for a file that should never be public, such as an environment file, a Git folder, a private key or a database dump, and the server answered 200 or 206.
- Common false alarms: A site that returns its normal page with status 200 for any unknown address. The bytes sent will then match that page.
- What to check: Look at the path, the status and the bytes sent. Find out whether such a file really exists where the web server can reach it.
- When to act: Always, until you have shown the answer held no file content. If it did, replace every password and key in that file.

### `credential-attack-succeeded`

**A sign-in worked right after an attack**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: One address failed to sign in 10 times, or attacked, and then signed in successfully within 15 minutes. Attack text that only sat in a search or query of an answered request does not count.
- Common false alarms: A real user who forgot their password and then remembered it. Many people behind one shared office address.
- What to check: Find which account signed in from that address, and what it did afterwards. Ask the owner whether it was them.
- When to act: When the owner did not do it, or the account is an administrator. Sign the account out everywhere and have the password changed.

### `auth-failure-burst-then-success`

**A sign-in worked after many failures**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: The server log shows a successful sign-in from a source that had just failed 5 or more times within a minute. A password may have been guessed.
- Common false alarms: A person who mistyped their password several times and then got it right.
- What to check: Find the account that signed in and ask its owner. Read what that session did.
- When to act: Unless the owner confirms it. End the session, change the password and look for new accounts or keys.

### `internal-path-leak`

**An internal-only route answered from outside**

- Watcher: nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A request to a route meant only for services talking to each other got an answer other than 404 at the public web server. The block that should hide it did not work.
- Common false alarms: The web server refusing the request with another error code, for example a rate limit, before it reached the hiding rule.
- What to check: Look at the status in the alert. Then check the web server configuration still returns 404 for internal routes.
- When to act: Immediately when the status is a success. Fix the web server rule and review what the route returned.

### `unknown-container`

**An unknown container is on the server**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A container is present that is not on the list of services this system is made of.
- Common false alarms: A new service not yet added to the list, or a temporary container someone started by hand.
- What to check: Look at its name and image. Ask who started it.
- When to act: When nobody started it. It may be a miner or a backdoor. Stop it and keep a copy for study.

### `privileged-container`

**A container has full control of the server**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A container runs in privileged mode, which gives it full access to the server.
- Common false alarms: A debugging or system tool that someone started this way on purpose.
- What to check: Confirm who started it and whether it really needs this.
- When to act: When nobody can explain it.

### `docker-socket-mount`

**A container can control all containers**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A container has access to the Docker control socket. Whoever controls that container controls the server.
- Common false alarms: A management or log tool installed on purpose.
- What to check: Confirm which tool it is and who added it.
- When to act: When it was not added on purpose, or the container is reachable from the internet.

### `host-root-mount`

**A container can see the whole server disk**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low. A host event that is not a confirmed threat takes the level the host watcher gave it.
- What it means: A container has the entire server file system attached to it.
- Common false alarms: A backup or monitoring tool set up this way on purpose.
- What to check: Confirm which tool it is and whether the access is read-only.
- When to act: When nobody added it on purpose.

### `unexpected-image`

**A service runs a program image we did not build**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One of the backend services is running from an image whose name does not match our own builds.
- Common false alarms: An image renamed in the deployment files, or a temporary test image.
- What to check: Compare the image name with what the deployment files say.
- When to act: When the deployment files do not mention it. Replace the container from a trusted build.

### `new-superuser`

**A new database super-administrator**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A Postgres account with unlimited rights appeared since the last check.
- Common false alarms: A database setup or migration you ran yourself.
- What to check: Ask who created it and when.
- When to act: Immediately if nobody did. Disable the account and review recent database activity.

### `new-role`

**A new database account**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A Postgres account appeared since the last check.
- Common false alarms: Adding a new service, or a planned migration.
- What to check: Match the account name to a recent change.
- When to act: When nobody created it, or it can copy the whole database (replication).

### `role-privilege-gained`

**A database account got more power**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: An existing Postgres account gained super-administrator, replication, account-creation or row-security bypass rights.
- Common false alarms: A planned permission change.
- What to check: The alert names the account and the new right. Ask who granted it.
- When to act: Immediately if nobody did. Remove the right.

### `new-user`

**A new Mongo database user**

- Watcher: db-mongo
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A user appeared in Mongo since the last check.
- Common false alarms: A setup script run for a new service.
- What to check: Look at the user name and roles. Ask who created it.
- When to act: When nobody did, above all if it has a powerful role. Remove it.

### `new-acl-user`

**A new Redis user**

- Watcher: db-redis
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A Redis user appeared since the last check.
- Common false alarms: A setup script run for a new service.
- What to check: Ask who created it and whether it has full access.
- When to act: When nobody did. Remove it and change the Redis passwords.

### `acl-user-escalated`

**A Redis user got full access**

- Watcher: db-redis
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A Redis user that was limited can now run every command on every key.
- Common false alarms: A planned configuration change.
- What to check: Ask who changed the user.
- When to act: Immediately if nobody did.

### `auth-compromise-ssh-root`

**Someone signed in to the server as root**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: A remote (SSH) sign-in as root, the all-powerful account, succeeded.
- Common false alarms: An administrator or a hosting provider tool signing in as root on purpose.
- What to check: Look at the source address and time. Ask the team and the hosting provider whether it was them.
- When to act: Immediately if nobody claims it. Assume the whole server is taken over.

### `auth-compromise-ssh-user`

**An unapproved account signed in to the server**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: A remote (SSH) sign-in succeeded for an account that is not on the allowed list.
- Common false alarms: A new team member or a new deploy account that was not added to the list.
- What to check: Confirm who owns the account and who created it.
- When to act: Immediately if nobody claims it. Disable the account and look at what it ran.

### `auth-ssh-new-source`

**A server sign-in from a new address**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: An allowed account signed in to the server from an address never seen for it before. The first hour after the very first start is learned silently.
- Common false alarms: Working from home or travelling. A changed home internet address. A new build runner.
- What to check: Ask the account owner whether they signed in from that address at that time.
- When to act: When the owner says no. Remove their server key and treat the account as stolen.

### `host-ssh-login`

**A signed-in session from a new source**

- Watcher: host
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low. A host event that is not a confirmed threat takes the level the host watcher gave it.
- What it means: The list of people currently signed in to the server shows a user and source never seen before.
- Common false alarms: A team member connecting from a new network, or someone using the server console.
- What to check: Ask that user whether it was them.
- When to act: When nobody claims the session.

### `auth-sudoers-edit`

**The rules for administrator rights were edited**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: Someone used sudo to open or change the sudoers file, which decides who may act as administrator.
- Common false alarms: Planned server setup or an administrator adding a deploy rule.
- What to check: Ask the named user what they changed. Read the current sudoers files.
- When to act: Immediately if the change was not planned.

### `auth-sudo-unexpected-user`

**An unapproved user ran an administrator command**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: sudo was used by an account that is not on the allowed list.
- Common false alarms: A new administrator or a system tool that was not added to the list.
- What to check: Look at the user and the command name in the alert.
- When to act: When you do not know the account, or the command changes users, services or files.

### `auth-root-session-unexpected`

**An unapproved user opened a root session**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A session with full administrator rights was opened by an account not on the allowed list.
- Common false alarms: A system job or a new administrator account missing from the list.
- What to check: Find out which account or job it was.
- When to act: When you cannot explain it.

### `auth-cron-edit`

**Scheduled tasks were changed**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A user changed their list of scheduled tasks (crontab). Attackers use these to keep access.
- Common false alarms: Planned maintenance, a backup job or a deployment script.
- What to check: List that user scheduled tasks and read each one.
- When to act: When a task downloads or runs something you do not recognise.

### `auth-new-user`

**A new server account was created**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A user account was added on the server.
- Common false alarms: Installing software that creates its own service account. A planned new team member.
- What to check: Find out who created it and what rights it has.
- When to act: When nobody created it on purpose. Disable the account.

### `auth-new-group`

**A new server group was created**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A user group was added on the server.
- Common false alarms: Installing or updating software.
- What to check: See whether a package was installed at that time.
- When to act: When it matches no installation or planned change.

### `auth-user-modified`

**A server account was changed**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The settings of a user account were changed, for example its groups or home folder.
- Common false alarms: Software updates or planned account maintenance.
- What to check: Look at which account changed and whether it gained administrator rights.
- When to act: When it gained rights and nobody planned that.

### `auth-group-modified`

**A server group was changed**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A user group was changed, for example a member was added.
- Common false alarms: Software installation or planned access changes.
- What to check: Look at the group. The sudo and docker groups give full control.
- When to act: When someone was added to a powerful group without a reason.

### `auth-user-deleted`

**A server account was deleted**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A user account was removed from the server.
- Common false alarms: Offboarding a team member or removing software.
- What to check: Confirm who removed it and why.
- When to act: When nobody planned it. It can be an attacker cleaning up.

### `auth-password-changed`

**A server password was changed**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The password of a server account was changed.
- Common false alarms: A user changing their own password, or a planned rotation.
- What to check: Ask the account owner whether they changed it.
- When to act: When they did not.

### `auth-shell-changed`

**A login shell was changed**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The program an account starts at sign-in was changed. This can turn a service account into a usable one.
- Common false alarms: A user choosing a different shell, or a software update.
- What to check: Look at which account changed and what the new shell is.
- When to act: When a service account gained a working shell.

### `log-tamper-multi-signal`

**A log file shows several signs of tampering**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: Within 15 minutes one log file showed two or more different signs: a long gap, time going backwards, or the file getting smaller. Someone may be hiding their tracks.
- Common false alarms: Log rotation that cuts the file in place on a quiet server. A server clock correction.
- What to check: Open the file around that time. Check whether log rotation or a restart happened then.
- When to act: When no rotation, restart or clock change explains it.

### `log-tamper-log-gap`

**A long silence in a log file**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: More than 15 minutes passed between two lines of the same log file.
- Common false alarms: A quiet night, a service with little traffic, or planned downtime.
- What to check: See whether the service was running and had traffic during the gap.
- When to act: When the service was busy but wrote nothing.

### `log-tamper-log-truncation`

**A log file got smaller**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A log file shrank between two reads, so content was removed or the file was emptied.
- Common false alarms: Normal log rotation that empties the file in place.
- What to check: Check the rotation schedule and look for the older copy of the file.
- When to act: When no rotation ran and no copy holds the missing lines.

### `log-tamper-out-of-order-timestamp`

**Log time went backwards**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A log line is more than 2 seconds older than the line before it.
- Common false alarms: Several processes writing to one file, a slow write or a server clock correction.
- What to check: Read the lines around it and see whether they look inserted.
- When to act: When it comes with a gap or a smaller file, or the lines look edited.

### `log-chain-broken`

**The watchdog record of events was altered**

- Watcher: network
- Dashboard severity: always critical (it comes from watchdog-self-protection).
- What it means: The watchdog keeps its records linked so that any edit or deletion shows. That link check now fails.
- Common false alarms: Restoring the database from a backup, or a manual cleanup of watchdog records.
- What to check: Read the reason in the alert. Ask whether anyone restored or edited the watchdog database.
- When to act: Always, unless a team member can show they did it. Someone may be erasing evidence.

## Attacks

Hostile activity with no sign that it worked.

### `decoy-hit`

**A decoy address was requested**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: Someone asked for a bait address, such as a fake administrator sign-in page or a fake secrets file. Nothing real is there and no page links to it, so the address was guessed by someone looking for a way in. The same address is reported once an hour.
- Common false alarms: A person on your team testing the traps, a security scanner you ordered, or someone who followed a link a stranger sent them.
- What to check: Look at what else that address asked for, before and after. Check whether it also tried to sign in.
- When to act: When the same address later signs in, reaches a protected page or sends attack text that is answered. Block it.

### `session-changed`

**A signed-in session moved to another device or country**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A session that was already signed in was used again from a different browser or system, or from a different country. A stolen sign-in cookie looks like this. A changed address alone is shown in the session view but raises no alert.
- Common false alarms: A VPN being switched on, travel, or a phone browser set to ask for the desktop site.
- What to check: Compare the old and new place and program in the session view, and ask the owner whether it was them.
- When to act: When both the program and the address changed and the owner did not do it. End their sessions and have the password changed.

### `account-sign-in-failures`

**Many failed sign-ins for one account**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One account had 10 failed sign-ins within 15 minutes, counted across all addresses. Someone may be guessing its password from many places.
- Common false alarms: The owner forgot the password. A program of theirs retrying an old one.
- What to check: Open the account view and see how many different addresses the failures came from.
- When to act: When the failures come from many addresses, or the account is an administrator. Ask the owner to change the password.

### `rate-limit-pressure`

**One address keeps hitting rate limits**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One address was told to slow down 300 times within 10 minutes. The limits are doing their job, but someone is pushing hard against them. A flood on the sign-in page has its own alert and is not counted here.
- Common false alarms: A broken script or page of ours that retries without waiting. Many people behind one shared office address.
- What to check: Open the rate-limit view and see which budget it spends: sign-up, chat, payments or general pages.
- When to act: When it spends the sign-up or payment budget, or the site slows down for others. Block the address.

### `fake-crawler-flood`

**One address keeps posing as a search crawler**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One address sent 20 requests within an hour claiming to be a search engine crawler, from an address that engine does not use. The web server refuses each of them.
- Common false alarms: A search engine that started using a new address range before our list was refreshed.
- What to check: See which crawler it claimed to be, and whether the list of crawler addresses was refreshed recently.
- When to act: When the claimed engine really did add that range (refresh the list), or when the same address also attacks.

### `attack-signature`

**A request carried attack text**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: A request contained SQL injection, cross-site scripting or path traversal text. The recorded outcome (refused at the edge, rate-limited, refused, not found, redirected, served, server error or unknown) says whether it got anything back, and when nothing came back it is low.
- Common false alarms: Automated internet scanners send these all day. A user searching for text that looks like code or SQL can also match.
- What to check: Read the outcome first. Then read the request path and see whether the same address sent other requests that succeeded.
- When to act: When the outcome is served, server error or unknown, or when the same address later signs in or reaches a protected page.

### `path-sweep`

**One address is guessing paths**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: low; stored as info: low.
- What it means: One address asked for 20 or more different paths that do not exist within 5 minutes. Verified search engine crawlers and missing website build files are not counted.
- Common false alarms: An old page or app version full of broken links. A link checker you run yourself.
- What to check: Read the sample paths. Random or software-specific names mean scanning.
- When to act: When any other request from that address succeeded on a sensitive route.

### `method-anomaly`

**A request that browsers do not send**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A request used a method such as TRACE, PROPFIND or CONNECT, or its first line was not valid HTTP, or one address had 3 or more requests in 10 minutes rejected by the web server before it could log them (what was asked is then unknown). The recorded outcome says whether it got anything back, and when nothing came back it is low.
- Common false alarms: A file-sharing client trying WebDAV. A program speaking another protocol to the web port.
- What to check: Read the outcome first, then see what else the address requested.
- When to act: When the outcome is served, server error or unknown.

### `slow-scan`

**A slow scan spread over hours**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: low; stored as info: low.
- What it means: One address asked for 5 or more different known scanner paths within 24 hours, spread over at least an hour, and got none of them. That pace can stay under the automatic ban.
- Common false alarms: A security scanner you arranged yourself.
- What to check: Look at the sample paths and whether the address was ever banned.
- When to act: When it keeps coming back, or any of its requests succeeded. Block the address.

### `large-response-after-attack`

**A large download after an attack**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: An API route sent 1 MiB or more to an address that attacked in the last 15 minutes. Data may be leaving.
- Common false alarms: A real user downloading a large file from an address that others use for scanning, or after a search whose text looked like an attack.
- What to check: Look at the path and the size. Find which account asked for it and whether that data is theirs.
- When to act: When the answer held data of other people, or no real user of yours made the request.

### `path-traversal`

**Tool input tried to reach other files**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: The name means input that climbs out of the allowed folder or names a system file. The tool watcher reports it inside suspicious-tool-argument, not as its own event.
- Common false alarms: A file tool given a relative path.
- What to check: Look at the tool and the input pattern.
- When to act: When the tool should never touch such files.

### `command-injection`

**Tool input tried to run a command**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: The name means input that tries to add a system command. The tool watcher reports it inside suspicious-tool-argument, not as its own event.
- Common false alarms: A coding tool that is meant to receive shell commands.
- What to check: Look at the tool and the input pattern.
- When to act: When the tool is not meant to run commands.

### `credential-shaped`

**Tool input looks like it holds a secret**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: The name means input that looks like an access key, a token or a private key. The tool watcher reports it inside suspicious-tool-argument, not as its own event.
- Common false alarms: A random identifier that looks like a key, or a user who pasted their own key on purpose.
- What to check: Find which tool received it and whether that tool sends data outside.
- When to act: When a real secret reached an untrusted tool. Replace that secret.

### `suspicious-tool-argument`

**A tool was called with suspicious input**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: Input sent to a connected tool looks like a file path escape, a system command or a secret key.
- Common false alarms: A coding or file tool that is meant to receive paths or commands.
- What to check: Look at the tool name, the user and which kind of pattern matched.
- When to act: When the tool has no reason to receive it, or the same user keeps trying.

### `suspicious-mcp-server`

**A suspicious tool server was added**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A user added a tool server that points at an internal address, a bare number address or an odd name, or added more than 3 servers within 10 minutes.
- Common false alarms: A user testing their own server, or adding several real servers in one sitting.
- What to check: Read the reason and the server address.
- When to act: When it points at an internal or cloud settings address. The safety check should have refused it.

### `unexpected-connection-source`

**A tool server connection went somewhere unexpected**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A tool server connection aimed at an internal or blocked address, or a server that worked before now connects to a different host.
- Common false alarms: The owner moved their server to a new host.
- What to check: Compare the old and new host. See whether the attempt was refused.
- When to act: When it reached an internal address, or the owner did not move the server.

### `connection-probing`

**Repeated failed tool server connections**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One server or user had 5 or more failed connections within a minute. At 10 it is treated as a confirmed threat.
- Common false alarms: A server that is simply down while the app keeps retrying.
- What to check: Look at the host and the failure reason.
- When to act: When the host changes between attempts or points at internal addresses.

### `denied-call-burst`

**Many refused tool calls**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: More than 10 tool calls from one server or user were refused or failed within a minute.
- Common false alarms: A broken tool, a used-up quota or a user declining permission requests.
- What to check: Look at the last result and the tool name.
- When to act: When calls were blocked by the safety rules. Someone may be testing what gets through.

### `auth-failure-burst`

**Many failed sign-ins in a short time**

- Watcher: log, db-mongo
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One source failed to sign in 5 or more times within a minute, either to the server or to the Mongo database.
- Common false alarms: A script or service using an old password. A person mistyping several times.
- What to check: Look at the source address and the account names tried. See whether any attempt then succeeded.
- When to act: When a success follows, or the source is inside your own network and should know the password.

### `login-failure-flood`

**Many failed sign-ins from one address**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One address collected 50 refused or rate-limited sign-ins within 15 minutes. Someone is guessing passwords. It is reported once an hour per address.
- Common false alarms: A program of yours that keeps retrying with an old password. A very large office behind one shared address.
- What to check: See whether the same address ever signed in successfully, and whether the automatic ban caught it.
- When to act: When it keeps going after a ban, or a sign-in from that address succeeds. Block the address and check the accounts.

### `auth-sudo-failure-burst`

**Repeated wrong administrator password**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One user failed the sudo password 3 or more times within 5 minutes.
- Common false alarms: A person mistyping, or a script that expects sudo without a password.
- What to check: Ask the user whether it was them.
- When to act: When it was not them. Someone may be using their account and guessing the password.

### `auth-sudo-ambiguous-line`

**A suspicious-looking sudo log line**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One sudo log line repeats the command or user field. Someone may have typed text that imitates a log entry to hide what really ran.
- Common false alarms: A real command whose arguments happen to contain those words.
- What to check: Read the full line in the server auth log.
- When to act: When you cannot explain the command.

### `unauthenticated-access-burst`

**Repeated wrong Redis password**

- Watcher: db-redis
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One client failed to sign in to Redis 3 or more times within a minute.
- Common false alarms: A service still using an old password after a change.
- What to check: Look at the client address.
- When to act: When the address is not one of your services.

### `error-rate-from-one-source`

**Most requests from one source are failing**

- Watcher: nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One address made at least 20 requests in a minute and half or more of them failed (4xx or 5xx).
- Common false alarms: A broken script or old app version retrying. A signed-out browser tab that keeps asking for data.
- What to check: Look at the paths it asked for. Random or admin paths mean scanning. One repeated path means a broken client.
- When to act: When it is clearly scanning and some of its requests succeed, or when the failures are server errors.

### `traffic-spike-with-high-error-rate`

**A flood of mostly failing requests from one source**

- Watcher: nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One address both flooded the site and had half or more of its requests fail. This looks like scanning or password guessing. It is treated more mildly if that address used an admin page successfully in the last 30 minutes.
- Common false alarms: A load test, or your own script with a mistake in it.
- What to check: Look at the paths and status codes for that address. Check whether any sign-in from it succeeded.
- When to act: When it continues, slows the site, or any sensitive request from it succeeded. Block the address.

### `unexpected-admin-access`

**A refused request to an admin page**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: A request to an administration route was refused. A 403 is reported at once. A 401 is reported when one address collects 10 in 5 minutes with no successful admin request in the last 30 minutes, or at once if the path is disguised or carries attack text.
- Common false alarms: A browser tab left open after the sign-in expired. A staff member opening a page their role does not allow.
- What to check: Look at the address, the path and how many requests it made. Check whether it is a known staff member.
- When to act: When the address is unknown and tries many admin paths, or any admin request from it succeeds.

### `unexpected-admin-db-access`

**An outside client used the Mongo admin database**

- Watcher: db-mongo
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: A signed-in client from outside the internal network is working in one of the Mongo system databases.
- Common false alarms: An administrator connecting through a new network path.
- What to check: Look at the client address and user name.
- When to act: When you do not know the address. Block it and change the password.

### `risky-command-from-unexpected-client`

**A dangerous Redis command from outside**

- Watcher: db-redis
- Dashboard severity: stored as confirmed-threat: critical; stored as suspicious: medium; stored as info: low.
- What it means: A client from outside the internal network ran a command that can change settings, wipe data or list every key.
- Common false alarms: An administrator connecting through a new network path.
- What to check: Look at the client address and the command.
- When to act: When you do not know the address. Block it and check the data is still there.

### `unusually-large-bulk-write`

**A very large database write**

- Watcher: db-mongo
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One Mongo operation that changes data touched 10,000 documents or more.
- Common false alarms: A cleanup job, a migration or an import.
- What to check: Look at the collection and the client. Match it to a scheduled job.
- When to act: When no job explains it, or data is missing or changed.

### `unusually-large-bulk-read`

**A very large database read**

- Watcher: db-mongo
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One Mongo read went through 10,000 documents or more.
- Common false alarms: A report, an export, a backup or a search with no index.
- What to check: Look at the collection and the client.
- When to act: When no job explains it. Someone may be copying the data.

### `injection-shaped-query`

**A database query looks like an injection attack**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A running query has a shape used in SQL injection, such as an always-true condition, an added second statement or a look into system tables.
- Common false alarms: Migration tools, database admin tools and monitoring queries that read system tables. Our own backup (pg_dump on the database local socket) is already excluded.
- What to check: Read the query shape in the alert and find which service runs such a query.
- When to act: When no part of your code writes that query.

### `repeated-auth-failure`

**Repeated failed database sign-ins**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The same database user failed to sign in 5 or more times within 5 minutes. The built-in Postgres reader cannot see failed sign-ins, so this needs another source.
- Common false alarms: A service still using an old password.
- What to check: Look at the user name and source address.
- When to act: When the source is not one of your services.

### `sensitive-table-access`

**A query touched sensitive data names**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A query used a table or column whose name suggests passwords, tokens or card data. This check is off unless an administrator turns it on, and it needs a source that lists the names a query touched.
- Common false alarms: Normal sign-in and billing code uses these tables all the time.
- What to check: Find which service and query it was.
- When to act: When a person or an unknown service ran it.

### `watchdog-admin-forged-token`

**Forged sign-in tokens against the watchdog**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One address sent several tokens to the watchdog admin API that were not signed by this platform. The watchdog refuses it for an hour (by default); a real admin sign-in is never refused.
- Common false alarms: A browser still holding a token from before the signing secret was changed. It stops after signing in again.
- What to check: Look at the address and what else it did in the web log.
- When to act: When the address also probes other pages, or it keeps returning after the ban ends.

### `fail2ban-ban`

**An address was blocked**

- Watcher: fail2ban
- Dashboard severity: stored as confirmed-threat: high; otherwise medium for a recidive rule or 10 or more failures, else low.
- What it means: The server intrusion blocker (fail2ban) banned an address after it misbehaved. The watchdog only records it.
- Common false alarms: A team member who mistyped a password too often.
- What to check: See which rule (jail) banned it and whether the address is yours.
- When to act: Rarely. Act if it is your own address, or the same attacker keeps coming back.

### `fail2ban-ban-burst`

**Many addresses were blocked at once**

- Watcher: fail2ban
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: fail2ban banned more than 25 addresses under one rule in a few seconds. The extra ones are summed into this one event.
- Common false alarms: A scanning wave that is normal on the internet.
- What to check: Look at the rule name, the count and the sample addresses.
- When to act: When it keeps happening or the site gets slow.

### `fail2ban-ban-spike`

**Bans rose sharply**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: At least 10 new bans appeared between two checks, about half a minute apart.
- Common false alarms: A wave of ordinary internet scanners.
- What to check: See which rules the bans came from.
- When to act: When it continues, or sign-ins succeed from similar addresses.

### `cve-probed`

**A weakness we are exposed to is being probed**

- Watcher: vuln
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: Requests in the logs are the kind used to exploit a published weakness, and the server runs a version that has it.
- Common false alarms: A product that is installed but not reachable from the internet.
- What to check: Open the posture page to see which version is running and whether any request was served.
- When to act: Immediately. Upgrade the product or block the path.

## Weak settings

A weakness in how something is set up.

### `sensitive-mount`

**A container can see sensitive server folders**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A container has a sensitive server folder attached, such as system settings, the root home folder or Docker data.
- Common false alarms: A monitoring or certificate tool that needs the folder.
- What to check: Look at which folder it is and whether the container can write to it.
- When to act: When it can write there, or nobody knows why it has it.

### `host-network`

**A container shares the server network**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low. A host event that is not a confirmed threat takes the level the host watcher gave it.
- What it means: A container uses the server network directly instead of its own isolated one.
- Common false alarms: A network or monitoring tool that needs it.
- What to check: Confirm which container it is and why it was set up this way.
- When to act: When nobody set it up on purpose.

### `root-process`

**A service is running as administrator**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A backend service container runs as root although it is not one of the few allowed to.
- Common false alarms: A new service whose setup needs root briefly and was not added to the allowed list.
- What to check: Check the user setting in the deployment files for that service.
- When to act: When the setting was changed without a reason.

### `auth-sudo-root-shell`

**A root command shell was opened**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A user used sudo to start a shell with full administrator rights.
- Common false alarms: Normal maintenance by an administrator.
- What to check: Confirm the user was doing maintenance at that time.
- When to act: When the user was not working then, or the account should not have these rights.

### `auth-su-root`

**A user switched to the root account**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The su command was used to become root.
- Common false alarms: Normal maintenance, or a setup script.
- What to check: Confirm who did it and why.
- When to act: When nobody expected it.

### `new-vulnerability`

**A new weakness was found in a software package**

- Watcher: vuln
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The daily dependency scan found a serious published weakness it had not seen before. It is raised higher if the same service had suspicious activity in the last hour.
- Common false alarms: A weakness in a part of the package that your code never uses.
- What to check: Read the advisory and see whether a fixed version exists.
- When to act: When it is critical and reachable from the internet, or marked as possibly being exploited.

### `unexpected-open-port`

**An unexpected port is open**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The server is listening to the outside on a port that is not on the expected list. By default only remote login and web ports are expected.
- Common false alarms: A hosting provider tool, or a service you opened on purpose.
- What to check: The alert names the port and the program holding it.
- When to act: When you do not know the program, or it is a database. Close the port.

### `unexpected-outbound`

**An internal service connected to the internet**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A service that should stay internal opened a connection to an outside address that is not on its allowed list.
- Common false alarms: A new feature calling a new provider, or a provider that changed its addresses.
- What to check: Look up who owns the destination address and what the service was doing.
- When to act: When you cannot explain the destination. Data may be leaving the server.

### `internet-exposed`

**A database is reachable from outside**

- Watcher: db-redis, db-mongo
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: Redis or Mongo can be reached from outside the internal network. The built-in readers cannot test this from inside, so it needs an outside probe.
- Common false alarms: A probe run from a place that is in fact trusted.
- What to check: Try to connect from an outside machine and check the firewall and published ports.
- When to act: Immediately. Close the port, then check for unknown data and users.

### `auth-disabled`

**Mongo has no access control**

- Watcher: db-mongo
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: Mongo is running without sign-in checks, so any client that reaches it can read and write.
- Common false alarms: A local development setup.
- What to check: Check the Mongo start settings.
- When to act: On any live server. Turn access control on.

### `no-authentication`

**A Redis user needs no password**

- Watcher: db-redis
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A Redis user is switched on with full access and no password.
- Common false alarms: A local development setup.
- What to check: Check the Redis user settings.
- When to act: On any live server. Set a password or switch the user off.

### `hba-trust`

**Postgres lets network clients in without a password**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A Postgres access rule trusts connections from the network with no password.
- Common false alarms: A closed development setup.
- What to check: Read the access rules file (pg_hba) and find the rule.
- When to act: On any live server. Require a password.

### `hba-weak-method`

**Postgres uses a weak sign-in method**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A Postgres access rule for network connections uses md5 or a plain password.
- Common false alarms: An old client that cannot use the stronger method yet.
- What to check: Find the rule and see which client needs it.
- When to act: When the database can be reached from an untrusted network.

### `weak-password-hashing`

**Postgres stores passwords the weak way**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: New Postgres passwords are not stored with the strong method (scram-sha-256).
- Common false alarms: An older database kept this way for an old client.
- What to check: Check the password encryption setting.
- When to act: Plan the change. It is urgent only if password data may have leaked.

### `new-extension`

**A database extension was installed**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A Postgres add-on appeared since the last check. Some add-ons can read files, reach the network or run code.
- Common false alarms: A migration that needs the add-on.
- What to check: Match the extension name to a recent change.
- When to act: When nobody installed it, above all if it is shown as a confirmed threat.

### `config-drift`

**The web server configuration differs from the saved copy**

- Watcher: nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The configuration the web server is running does not match the copy that is supposed to be deployed. This was seen on one check.
- Common false alarms: A deployment or reload that was still in progress.
- What to check: Wait for the next check. If it persists, compare the two files.
- When to act: When it turns into a confirmed drift, or nobody deployed or edited anything.

### `config-drift-confirmed`

**The web server configuration stayed different**

- Watcher: nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The running configuration differed from the saved copy on two or more checks in a row. The server is running something other than what was deployed.
- Common false alarms: A deployment that replaced the file without restarting the web server, so the old file is still in use.
- What to check: Compare the running file with the saved one and read every difference.
- When to act: When a difference was not made by your team. Restore the saved file and look for how it was changed.

### `tls-cert-expired`

**A website certificate has expired**

- Watcher: cert, nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: high; stored as info: high.
- What it means: The security certificate is past its end date. Browsers will warn visitors away.
- Common false alarms: An old certificate file that is no longer used.
- What to check: Open the site in a browser and look at the certificate date.
- When to act: Immediately. Renew it and reload the web server.

### `tls-cert-expiring-soon`

**A website certificate will expire soon**

- Watcher: cert, nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The certificate ends soon. Domain checks warn from 30 days before, and the web server file check from 14 days.
- Common false alarms: Automatic renewal that has not run yet.
- What to check: Check that automatic renewal is working.
- When to act: When 3 days or fewer are left.

### `tls-cert-unparseable`

**The certificate file is damaged**

- Watcher: nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The web server certificate file exists but cannot be read as a certificate.
- Common false alarms: A renewal that was caught while writing the file.
- What to check: Open the file and check it with a certificate tool.
- When to act: When it stays broken. The web server may fail to start. Restore or renew the certificate.

### `exposure-port-open`

**A port is newly open to the internet**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The outside check connected to a port on our public address that should not be reachable from the internet.
- Common false alarms: A port that was opened on purpose and not yet added to the expected list.
- What to check: Look at the firewall rules and at which container publishes that port.
- When to act: Immediately for a database, queue or Docker port. Close it first, then investigate.

### `exposure-file`

**A private file can be downloaded by anyone**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The outside check asked our public site for a file such as the environment file or the git folder and received its contents.
- Common false alarms: A page on purpose published under that name whose text looks like the file.
- What to check: Request the same path yourself and look at what comes back.
- When to act: Immediately. Block the path and change every secret the file held.

### `exposure-header`

**A security header is missing from the site**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The front page of the public site no longer sends one of the headers that tells browsers to protect visitors.
- Common false alarms: A maintenance page served during a deployment.
- What to check: Look at the latest change to the web server or website configuration.
- When to act: When it stays missing after the next check.

### `exposure-tls`

**The secure connection setup is weak or broken**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The public site still accepts an old TLS version, or presents a certificate that a browser would refuse.
- Common false alarms: A certificate renewal in progress at the moment of the check.
- What to check: Check the certificate dates and the allowed protocol versions in the web server.
- When to act: When the certificate is refused: visitors cannot use the site.

## Operational problems

The system or its monitoring is unwell. No attacker is implied.

### `crash-loop`

**A service keeps restarting**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: high; stored as info: high.
- What it means: A container restarted 3 or more times within 5 minutes.
- Common false alarms: A deployment where one service waits for another to start.
- What to check: Read the logs of that container just before it stopped. Look at the exit code.
- When to act: When it is still restarting after 10 minutes, or users are affected.

### `oom-killed`

**A service ran out of memory and was stopped**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: high; stored as info: high.
- What it means: The system killed a container because it used more memory than it was allowed.
- Common false alarms: One unusually large job, such as a big file.
- What to check: See whether it restarted, how much memory it may use and what it was doing.
- When to act: When it happens again.

### `container-oom`

**A container ran out of memory**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: high; stored as info: high.
- What it means: The name means a container ran out of memory. No watcher in the current code sends this kind; out-of-memory stops arrive as oom-killed.
- Common false alarms: An older stored event or a test record.
- What to check: Look at the container memory use and logs.
- When to act: When it happens again or the service stays down.

### `unhealthy`

**A service fails its health check**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A container is running but its own health check says it is not working.
- Common false alarms: A slow start after a deployment, or a busy moment.
- What to check: Read the container logs. See whether it recovered.
- When to act: When it stays unhealthy for more than a few minutes.

### `not-running`

**A service is stopped**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A known container has stopped with an error, is dead or is paused.
- Common false alarms: Someone stopped or paused it for maintenance.
- What to check: Read its last log lines and exit code.
- When to act: When nobody stopped it on purpose and it does not come back.

### `container-missing`

**A service disappeared**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A known container that had been seen running was absent from 3 checks in a row. One that was never seen running here is not reported.
- Common false alarms: A deployment that removed or replaced it, or a service you retired.
- What to check: See whether a deployment ran. List the containers on the server.
- When to act: When nobody removed it.

### `host-failed-units`

**A server background service failed**

- Watcher: host
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low. A host event that is not a confirmed threat takes the level the host watcher gave it.
- What it means: One or more system services on the server are in a failed state.
- Common false alarms: A one-time job that failed once and does not matter.
- What to check: The alert names the services. Read their status and logs.
- When to act: When a firewall, backup, intrusion blocker or Docker service is among them.

### `host-disk-high`

**A server disk is filling up**

- Watcher: host
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low. A host event that is not a confirmed threat takes the level the host watcher gave it.
- What it means: A disk is 85 percent full or more. From 95 percent it is raised as high.
- Common false alarms: A temporary build or backup that frees the space again.
- What to check: Find the largest folders. Old images and logs are the usual cause.
- When to act: At 95 percent. A full disk stops databases and can lose data.

### `host-memory-high`

**The server is low on memory**

- Watcher: host
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low. A host event that is not a confirmed threat takes the level the host watcher gave it.
- What it means: The server is using 90 percent of its memory or more.
- Common false alarms: A build or a large job running for a short time.
- What to check: See which containers use the most memory.
- When to act: When it stays high or services start being killed.

### `host-load-high`

**The server is very busy**

- Watcher: host
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low. A host event that is not a confirmed threat takes the level the host watcher gave it.
- What it means: The average load over 5 minutes is more than twice the number of processors.
- Common false alarms: A deployment build or a heavy scheduled job.
- What to check: See which processes use the processor.
- When to act: When it lasts and you do not recognise the busy process. It may be a crypto miner.

### `disk-usage`

**Disk usage report**

- Watcher: host
- Dashboard severity: stored as confirmed-threat: high; otherwise high from 95 percent full, medium from 85 percent, else low.
- What it means: The name means a reading of how full a disk is. No watcher in the current code sends this kind; full disks arrive as host-disk-high.
- Common false alarms: An older stored event or a test record.
- What to check: Check how full the disk is now.
- When to act: When it is 95 percent full or more.

### `disk-full`

**A disk is full**

- Watcher: host
- Dashboard severity: stored as confirmed-threat: high; otherwise high from 95 percent full, medium from 85 percent, else low.
- What it means: The name means a disk has no space left. No watcher in the current code sends this kind; full disks arrive as host-disk-high.
- Common false alarms: An older stored event or a test record.
- What to check: Check how full the disk is now.
- When to act: When it is really full. Free space before databases are damaged.

### `connection-spike`

**A jump in database connections**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A database has at least 40 open connections and at least 2.5 times its recent average. It is reported at most once in 6 hours per database.
- Common false alarms: A deployment, a traffic peak or a service reopening its connections.
- What to check: See which service opened them and whether traffic grew too.
- When to act: When the database starts refusing connections or the source is unknown.

### `long-running-query`

**A database query has run for a long time**

- Watcher: db-postgres
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A query has been running for 5 minutes or more.
- Common false alarms: A backup, a migration or a big report.
- What to check: Look at the user and the query shape.
- When to act: When it blocks other work, or nobody knows why it is running.

### `memory-spike`

**Redis memory jumped**

- Watcher: db-redis
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: Between two checks Redis memory use at least tripled and grew by at least 50 MB.
- Common false alarms: A restart filling the cache again, or a big batch job.
- What to check: See what changed in traffic or jobs at that time.
- When to act: When it keeps growing toward the memory limit.

### `key-count-spike`

**Redis key count jumped**

- Watcher: db-redis
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: Between two checks the number of Redis keys at least tripled and grew by at least 10,000.
- Common false alarms: A restart filling the cache again, or a big batch job.
- What to check: See which feature writes many keys.
- When to act: When it keeps growing or the keys look like they come from an outsider.

### `error-rate-spike`

**A jump in logged errors**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One log file recorded at least 10 errors in a minute, and at least 3 times its usual rate over the last 10 minutes.
- Common false alarms: A deployment, a restart, or an outside provider being down for a short time.
- What to check: Open that log file around the time of the alert and read the most common error.
- When to act: When the errors keep coming after a few minutes, or users report that something is broken.

### `traffic-spike`

**One source is sending a lot of traffic**

- Watcher: nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: One address sent at least 600 requests in a minute, and at least 5 times its own usual rate.
- Common false alarms: A search engine crawler, a load test, a monitoring tool or a busy office behind one address.
- What to check: Look at which pages the address is requesting and what it says it is.
- When to act: When the site gets slow, or the requests target sign-in, payment or costly features.

### `tool-call-spike`

**An unusual number of tool calls**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: More than 60 tool calls came from one server or one user within a minute.
- Common false alarms: An automated task or an AI agent working through a long job.
- What to check: Look at which tool was called and by whom.
- When to act: When it keeps going, costs money or touches data the user should not need.

### `tls-cert-missing`

**A certificate is missing**

- Watcher: cert
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: high; stored as info: high.
- What it means: The name means an expected certificate is not there. No watcher in the current code sends this kind.
- Common false alarms: An older stored event or a test record.
- What to check: Open the site in a browser and look at its certificate.
- When to act: When the site has no valid certificate.

### `tls-cert-unreadable`

**A website certificate could not be checked**

- Watcher: cert
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The watchdog could not connect to a domain and read its certificate.
- Common false alarms: A short network or name lookup problem.
- What to check: Open the site in a browser.
- When to act: When the site is down or shows a certificate error.

### `config-source-unavailable`

**The web server configuration could not be read**

- Watcher: nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: low; stored as info: low.
- What it means: The watchdog could not read one of the two configuration copies, so it cannot compare them right now.
- Common false alarms: A deployment moving files, or a folder that was never made available to the watchdog.
- What to check: The alert says which side is missing. Check that the file exists and the watchdog may read it.
- When to act: When it lasts more than a few hours, because configuration changes go unnoticed meanwhile.

### `monitoring-gap`

**Part of the monitoring is not working**

- Watcher: nginx
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: low; stored as info: low.
- What it means: The watchdog cannot check something it should: it could not open the web server certificate file, or its own test request was not refused and recorded as expected.
- Common false alarms: A deployment or restart in progress. A certificate folder that is not shared with the watchdog, or file permissions that changed on renewal.
- What to check: Read the alert text. For the certificate, check that the file exists and the watchdog may read it. For the self-test, check that the web server is up and that its access log is still being written and read.
- When to act: When it lasts more than a few minutes, because attacks may go unseen meanwhile, or when the website also shows certificate errors.

### `log-input-lost`

**A log the watchdog was reading is gone**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: medium.
- What it means: A log source that could be read before can no longer be read. The watchdog is blind to it until it returns.
- Common false alarms: Log rotation caught halfway, or a permission change during a deployment.
- What to check: Check that the file exists and who may read it.
- When to act: When it does not come back, or the file was deleted or locked by someone unknown.

### `watchers-silenced`

**Part of the watchdog stopped reporting**

- Watcher: network
- Dashboard severity: always critical (it comes from watchdog-self-protection).
- What it means: One or more watchers stopped sending their sign of life for too long (10 minutes by default). What they watch is not being watched.
- Common false alarms: A crash after an update, or a server so overloaded that tasks stall.
- What to check: The alert names the watchers. Read the watchdog logs and restart it if needed.
- When to act: When a restart does not help, or other alerts suggest someone is on the server.

### `exposure-unreachable`

**The public site did not answer from outside**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The outside check could not connect to the web port of our public address.
- Common false alarms: A short network problem, or a deployment restarting the web server.
- What to check: Open the site from another network.
- When to act: When the site is really down.

## Activity

Recorded for information.

### `self-probe`

**The watchdog tested itself**

- Watcher: log
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: The harmless test request the watchdog sends to its own web server was seen in the access log. It is not counted as an attack.
- Common false alarms: None. It is expected on a schedule.
- What to check: Nothing. Look closer only if a monitoring gap about the self-test appears.
- When to act: When these stop appearing while the self-test is switched on.

### `fail2ban-unban`

**A block was lifted**

- Watcher: fail2ban
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: low; stored as info: low.
- What it means: fail2ban removed a ban, usually because the ban time ran out.
- Common false alarms: None. This is normal activity.
- What to check: Nothing, unless you did not expect that address to be allowed again.
- When to act: When someone lifted a ban on an attacker by hand without a reason.

### `fail2ban-unban-burst`

**Many blocks were lifted at once**

- Watcher: fail2ban
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: More than 25 bans under one rule ended in a few seconds.
- Common false alarms: Many bans expiring together, or the blocker restarting.
- What to check: See whether fail2ban restarted.
- When to act: When someone cleared the bans on purpose and nobody on the team did.

### `mcp-server-registered`

**A tool server was added**

- Watcher: mcp
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: A user connected a new tool server. This is recorded for information.
- Common false alarms: None. This is normal activity.
- What to check: Nothing, unless a related alert appears.
- When to act: Only together with a suspicious server alert.

### `host-reboot-required`

**The server needs a restart**

- Watcher: host
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low. A host event that is not a confirmed threat takes the level the host watcher gave it.
- What it means: Installed updates only take effect after the server is restarted.
- Common false alarms: None. It is a reminder, not a problem.
- What to check: Plan a quiet time to restart.
- When to act: When the waiting update fixes a serious security problem.

### `host-security-updates`

**Security updates are waiting**

- Watcher: host
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low. A host event that is not a confirmed threat takes the level the host watcher gave it.
- What it means: The server has security updates that are not installed yet.
- Common false alarms: Updates that the automatic installer will apply within a day.
- What to check: See how many are waiting and whether automatic updates are working.
- When to act: When they stay uninstalled for more than a few days.

### `exposure-fixed`

**An exposure problem is gone**

- Watcher: network
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: Something the outside check reported earlier is no longer there.
- Common false alarms: A problem that comes and goes will report again.
- What to check: Nothing, unless you did not expect it to be fixed.
- When to act: Not needed.

### `deployment`

**A new version was deployed**

- Watcher: container
- Dashboard severity: stored as confirmed-threat: high; stored as suspicious: medium; stored as info: low.
- What it means: Marks on the timeline when a release went live, so a change in behaviour can be matched to it.
- Common false alarms: None. It records what the deployment script wrote.
- What to check: Compare the alerts before and after it.
- When to act: When nobody on the team started it.
