import type { CoreText } from '../../shared/index.ts';

// Where `require` keeps its reasons, a line per reason; next to the mark of Debian, so it goes away with the reboot too.
export const RebootReasonsPath = '/run/taskop-reboot-reasons';

// the reason when needrestart finds a newer kernel than the running one; one object, so repeats drop out by identity
export const KernelReason: CoreText = { code: 'core.reboot.kernel', params: {} };
