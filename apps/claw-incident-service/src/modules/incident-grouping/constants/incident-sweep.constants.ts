export const INCIDENT_SWEEP_LOCK_KEY = 'incident:sweep:lock';
// The lock time, the run budget and the step cap are the registry settings `incident.sweepLockSeconds`,
// `incident.sweepRunBudgetSeconds` and `incident.sweepMaxSteps`; the lowest lock time is above the highest budget.
// invariant(math): resolution of the timer that checks whether the configured sweep interval has passed
export const INCIDENT_SWEEP_TICK_MS = 60_000;

export const INCIDENT_RELEASE_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
`;

// invariant(unit): milliseconds in one second, used to convert settings given in seconds
export const MS_PER_SECOND = 1000;
// invariant(unit): milliseconds in one minute, used to convert settings given in minutes
export const MS_PER_MINUTE = 60_000;
// invariant(unit): milliseconds in one day, used to convert settings given in days
export const MS_PER_DAY = 86_400_000;
