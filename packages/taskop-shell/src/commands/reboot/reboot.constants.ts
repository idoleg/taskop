/**
 * The mark of Debian that the host needs a reboot. `/run` is a tmpfs: the mark goes away with the reboot itself.
 * Packages set it, and `reboot(ctx).require` of the core too.
 */
export const RebootRequiredPath = '/run/reboot-required';

// the packages that set the mark, a line per package
export const RebootRequiredPackagesPath = '/run/reboot-required.pkgs';
