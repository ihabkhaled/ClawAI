import type { DetectorCatalogEntry } from './detector-catalog.types';

/** Containers and the health of the host machine. */
export const SERVER_DETECTORS: Readonly<Record<string, DetectorCatalogEntry>> = {
  'unknown-container': {
    watcher: 'container',
    title: 'An unknown container is on the server',
    meaning: 'A container is present that is not on the list of services this system is made of.',
    falsePositives:
      'A new service not yet added to the list, or a temporary container someone started by hand.',
    check: 'Look at its name and image. Ask who started it.',
    escalate:
      'When nobody started it. It may be a miner or a backdoor. Stop it and keep a copy for study.',
  },
  'privileged-container': {
    watcher: 'container',
    title: 'A container has full control of the server',
    meaning: 'A container runs in privileged mode, which gives it full access to the server.',
    falsePositives: 'A debugging or system tool that someone started this way on purpose.',
    check: 'Confirm who started it and whether it really needs this.',
    escalate: 'When nobody can explain it.',
  },
  'docker-socket-mount': {
    watcher: 'container',
    title: 'A container can control all containers',
    meaning:
      'A container has access to the Docker control socket. Whoever controls that container controls the server.',
    falsePositives: 'A management or log tool installed on purpose.',
    check: 'Confirm which tool it is and who added it.',
    escalate: 'When it was not added on purpose, or the container is reachable from the internet.',
  },
  'host-root-mount': {
    watcher: 'container',
    title: 'A container can see the whole server disk',
    meaning: 'A container has the entire server file system attached to it.',
    falsePositives: 'A backup or monitoring tool set up this way on purpose.',
    check: 'Confirm which tool it is and whether the access is read-only.',
    escalate: 'When nobody added it on purpose.',
  },
  'unexpected-image': {
    watcher: 'container',
    title: 'A service runs a program image we did not build',
    meaning:
      'One of the backend services is running from an image whose name does not match our own builds.',
    falsePositives: 'An image renamed in the deployment files, or a temporary test image.',
    check: 'Compare the image name with what the deployment files say.',
    escalate:
      'When the deployment files do not mention it. Replace the container from a trusted build.',
  },
  'sensitive-mount': {
    watcher: 'container',
    title: 'A container can see sensitive server folders',
    meaning:
      'A container has a sensitive server folder attached, such as system settings, the root home folder or Docker data.',
    falsePositives: 'A monitoring or certificate tool that needs the folder.',
    check: 'Look at which folder it is and whether the container can write to it.',
    escalate: 'When it can write there, or nobody knows why it has it.',
  },
  'host-network': {
    watcher: 'container',
    title: 'A container shares the server network',
    meaning: 'A container uses the server network directly instead of its own isolated one.',
    falsePositives: 'A network or monitoring tool that needs it.',
    check: 'Confirm which container it is and why it was set up this way.',
    escalate: 'When nobody set it up on purpose.',
  },
  'root-process': {
    watcher: 'container',
    title: 'A service is running as administrator',
    meaning:
      'A backend service container runs as root although it is not one of the few allowed to.',
    falsePositives:
      'A new service whose setup needs root briefly and was not added to the allowed list.',
    check: 'Check the user setting in the deployment files for that service.',
    escalate: 'When the setting was changed without a reason.',
  },
  'crash-loop': {
    watcher: 'container',
    title: 'A service keeps restarting',
    meaning: 'A container restarted 3 or more times within 5 minutes.',
    falsePositives: 'A deployment where one service waits for another to start.',
    check: 'Read the logs of that container just before it stopped. Look at the exit code.',
    escalate: 'When it is still restarting after 10 minutes, or users are affected.',
  },
  'oom-killed': {
    watcher: 'container',
    title: 'A service ran out of memory and was stopped',
    meaning: 'The system killed a container because it used more memory than it was allowed.',
    falsePositives: 'One unusually large job, such as a big file.',
    check: 'See whether it restarted, how much memory it may use and what it was doing.',
    escalate: 'When it happens again.',
  },
  'container-oom': {
    watcher: 'container',
    title: 'A container ran out of memory',
    meaning:
      'The name means a container ran out of memory. No watcher in the current code sends this kind; out-of-memory stops arrive as oom-killed.',
    falsePositives: 'An older stored event or a test record.',
    check: 'Look at the container memory use and logs.',
    escalate: 'When it happens again or the service stays down.',
  },
  unhealthy: {
    watcher: 'container',
    title: 'A service fails its health check',
    meaning: 'A container is running but its own health check says it is not working.',
    falsePositives: 'A slow start after a deployment, or a busy moment.',
    check: 'Read the container logs. See whether it recovered.',
    escalate: 'When it stays unhealthy for more than a few minutes.',
  },
  'not-running': {
    watcher: 'container',
    title: 'A service is stopped',
    meaning: 'A known container has stopped with an error, is dead or is paused.',
    falsePositives: 'Someone stopped or paused it for maintenance.',
    check: 'Read its last log lines and exit code.',
    escalate: 'When nobody stopped it on purpose and it does not come back.',
  },
  'container-missing': {
    watcher: 'container',
    title: 'A service disappeared',
    meaning:
      'A known container that had been seen running was absent from 3 checks in a row. One that was never seen running here is not reported.',
    falsePositives: 'A deployment that removed or replaced it, or a service you retired.',
    check: 'See whether a deployment ran. List the containers on the server.',
    escalate: 'When nobody removed it.',
  },
  'host-failed-units': {
    watcher: 'host',
    title: 'A server background service failed',
    meaning: 'One or more system services on the server are in a failed state.',
    falsePositives: 'A one-time job that failed once and does not matter.',
    check: 'The alert names the services. Read their status and logs.',
    escalate: 'When a firewall, backup, intrusion blocker or Docker service is among them.',
  },
  'host-disk-high': {
    watcher: 'host',
    title: 'A server disk is filling up',
    meaning: 'A disk is 85 percent full or more. From 95 percent it is raised as high.',
    falsePositives: 'A temporary build or backup that frees the space again.',
    check: 'Find the largest folders. Old images and logs are the usual cause.',
    escalate: 'At 95 percent. A full disk stops databases and can lose data.',
  },
  'host-memory-high': {
    watcher: 'host',
    title: 'The server is low on memory',
    meaning: 'The server is using 90 percent of its memory or more.',
    falsePositives: 'A build or a large job running for a short time.',
    check: 'See which containers use the most memory.',
    escalate: 'When it stays high or services start being killed.',
  },
  'host-load-high': {
    watcher: 'host',
    title: 'The server is very busy',
    meaning: 'The average load over 5 minutes is more than twice the number of processors.',
    falsePositives: 'A deployment build or a heavy scheduled job.',
    check: 'See which processes use the processor.',
    escalate: 'When it lasts and you do not recognise the busy process. It may be a crypto miner.',
  },
  'disk-usage': {
    watcher: 'host',
    title: 'Disk usage report',
    meaning:
      'The name means a reading of how full a disk is. No watcher in the current code sends this kind; full disks arrive as host-disk-high.',
    falsePositives: 'An older stored event or a test record.',
    check: 'Check how full the disk is now.',
    escalate: 'When it is 95 percent full or more.',
  },
  'disk-full': {
    watcher: 'host',
    title: 'A disk is full',
    meaning:
      'The name means a disk has no space left. No watcher in the current code sends this kind; full disks arrive as host-disk-high.',
    falsePositives: 'An older stored event or a test record.',
    check: 'Check how full the disk is now.',
    escalate: 'When it is really full. Free space before databases are damaged.',
  },
  'host-reboot-required': {
    watcher: 'host',
    title: 'The server needs a restart',
    meaning: 'Installed updates only take effect after the server is restarted.',
    falsePositives: 'None. It is a reminder, not a problem.',
    check: 'Plan a quiet time to restart.',
    escalate: 'When the waiting update fixes a serious security problem.',
  },
  'host-security-updates': {
    watcher: 'host',
    title: 'Security updates are waiting',
    meaning: 'The server has security updates that are not installed yet.',
    falsePositives: 'Updates that the automatic installer will apply within a day.',
    check: 'See how many are waiting and whether automatic updates are working.',
    escalate: 'When they stay uninstalled for more than a few days.',
  },
};
