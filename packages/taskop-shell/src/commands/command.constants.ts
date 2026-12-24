/**
 * The exit code of bash for a program that is not in PATH. A command whose program may be missing on a host
 * (`docker`, `ip`, `timedatectl`) lists it in `exitCodes` and gives `null` for it: no program is an answer, not a failure.
 */
export const ProgramNotFound = 127;
