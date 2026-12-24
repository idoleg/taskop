// On a freshly booted server unattended-upgrades holds the dpkg lock for minutes: wait for it instead of failing.
export const AptLockTimeoutOptions: readonly string[] = ['-o', 'DPkg::Lock::Timeout=300'];

export const AptPeriodicDirectory = '/var/lib/apt/periodic';

/** Touched by `aptGetUpdate`; its age is the age of the package lists. */
export const AptUpdateStampPath = `${AptPeriodicDirectory}/update-success-stamp`;
